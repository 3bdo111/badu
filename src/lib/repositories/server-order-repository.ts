import crypto from "crypto";
import { isColorAvailable } from "@/lib/store/color-availability";
import { colorKeyFromName } from "@/lib/types/product";
import { getDb } from "@/lib/db/db";
import { calculateShipping } from "@/lib/store/shipping";

export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PROCESSING"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED"
  | "ARCHIVED";

export interface OrderCustomerInfo {
  name: string;
  phone: string;
  email?: string;
  address: string;
  city: string;
  country: string;
  notes?: string;
}

export interface OrderItemInput {
  productId: string;
  size: string;
  quantity: number;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  productId: string;
  productNameEn: string;
  productNameAr: string;
  size: string;
  colorNameEn: string;
  colorNameAr: string;
  quantity: number;
  pricePerUnit: number;
  lineTotal: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: "CASH_ON_DELIVERY";
  paymentStatus: "PENDING" | "PAID";
  subtotalAmount: number;
  totalAmount: number;
  currency: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  shippingAddress: string;
  city: string;
  country: string;
  notes: string;
  stockRestored: boolean;
  createdAt: string;
  updatedAt: string;
  items: OrderItemRecord[];
}

interface DbOrderRow {
  id: string;
  order_number: string;
  status: string;
  payment_method: string;
  payment_status: string;
  subtotal_amount: number;
  total_amount: number;
  currency: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  shipping_address: string;
  city: string;
  country: string;
  notes: string | null;
  stock_restored: number;
  created_at: string;
  updated_at: string;
}

interface DbOrderItemRow {
  id: string;
  order_id: string;
  product_id: string;
  product_name_en: string;
  product_name_ar: string;
  size: string;
  color_name_en: string;
  color_name_ar: string;
  quantity: number;
  price_per_unit: number;
  line_total: number;
}

function mapOrderRows(order: DbOrderRow, items: DbOrderItemRow[]): OrderRecord {
  return {
    id: order.id,
    orderNumber: order.order_number,
    status: order.status as OrderStatus,
    paymentMethod: "CASH_ON_DELIVERY",
    paymentStatus: order.payment_status as "PENDING" | "PAID",
    subtotalAmount: order.subtotal_amount,
    totalAmount: order.total_amount,
    currency: order.currency,
    customerName: order.customer_name,
    customerPhone: order.customer_phone,
    customerEmail: order.customer_email || "",
    shippingAddress: order.shipping_address,
    city: order.city,
    country: order.country,
    notes: order.notes || "",
    stockRestored: Boolean(order.stock_restored),
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    items: items.map((item) => ({
      id: item.id,
      orderId: item.order_id,
      productId: item.product_id,
      productNameEn: item.product_name_en,
      productNameAr: item.product_name_ar,
      size: item.size,
      colorNameEn: item.color_name_en,
      colorNameAr: item.color_name_ar,
      quantity: item.quantity,
      pricePerUnit: item.price_per_unit,
      lineTotal: item.line_total,
    })),
  };
}

export class OrderTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Invalid order status transition from ${from} to ${to}.`);
    this.name = "OrderTransitionError";
  }
}

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED", "ARCHIVED"],
  CONFIRMED: ["PROCESSING", "CANCELLED", "ARCHIVED"],
  PROCESSING: ["SHIPPED", "CANCELLED", "ARCHIVED"],
  SHIPPED: ["DELIVERED", "CANCELLED", "ARCHIVED"],
  DELIVERED: ["ARCHIVED"],
  CANCELLED: ["ARCHIVED"],
  ARCHIVED: ["PENDING", "CONFIRMED", "CANCELLED"],
};

export const serverOrderRepository = {
  async createOrder(customer: OrderCustomerInfo, cartItems: OrderItemInput[]): Promise<OrderRecord> {
    if (!cartItems || cartItems.length === 0) {
      throw new Error("Cannot place an order with an empty cart.");
    }

    const orderId = `ord-${crypto.randomUUID()}`;
    const orderNumber = `BADU-${Math.floor(100000 + Math.random() * 900000)}`;
    const now = new Date().toISOString();

    const db = await getDb();

    let subtotal = 0;
    let currency = "USD";
    const preparedItems: DbOrderItemRow[] = [];

    await db.transaction(async (tx) => {
      // 1. Revalidate products, stock, and calculate line totals
      for (const item of cartItems) {
        const product = await tx.get<{
          id: string;
          slug: string;
          price: number;
          currency: string;
          name_en: string;
          name_ar: string;
        }>("SELECT * FROM products WHERE (id = ? OR slug = ?) AND available = 1", [item.productId, item.productId]);

        if (!product) {
          throw new Error(`Product is no longer available.`);
        }

        const stockRow = await tx.get<{ quantity: number }>(
          "SELECT quantity FROM product_stock WHERE product_id = ? AND size = ?",
          [product.id, item.size]
        );

        const currentStock = stockRow ? stockRow.quantity : 0;
        if (currentStock < item.quantity) {
          throw new Error(`Insufficient stock for size ${item.size}. Only ${currentStock} available.`);
        }

        // Orders carry no color choice, so record the first colorway that is
        // open for ordering. Refuse the line when every colorway is closed.
        const colorRows = await tx.all<{ name_en: string; name_ar: string }>(
          "SELECT name_en, name_ar FROM product_colors WHERE product_id = ? ORDER BY id",
          [product.id]
        );
        const colorRow =
          colorRows.length === 0
            ? undefined
            : colorRows.find((c) => isColorAvailable(product.slug, colorKeyFromName(c.name_en)));
        if (colorRows.length > 0 && !colorRow) {
          throw new Error("Product is no longer available.");
        }

        const lineTotal = product.price * item.quantity;
        subtotal += lineTotal;
        currency = product.currency || "USD";

        // Deduct stock atomically
        const stockResult = await tx.run(
          "UPDATE product_stock SET quantity = quantity - ? WHERE product_id = ? AND size = ? AND quantity >= ?",
          [item.quantity, product.id, item.size, item.quantity]
        );

        if (stockResult.changes === 0) {
          throw new Error(`Failed to reserve stock for size ${item.size}. Please try again.`);
        }

        preparedItems.push({
          id: `item-${crypto.randomUUID()}`,
          order_id: orderId,
          product_id: product.id,
          product_name_en: product.name_en,
          product_name_ar: product.name_ar,
          size: item.size,
          color_name_en: colorRow?.name_en || "Desert Sand",
          color_name_ar: colorRow?.name_ar || "رمال الصحراء",
          quantity: item.quantity,
          price_per_unit: product.price,
          line_total: lineTotal,
        });
      }

      // 2. Insert main order record
      await tx.run(
        `INSERT INTO orders (
          id, order_number, status, payment_method, payment_status,
          subtotal_amount, total_amount, currency, customer_name, customer_phone,
          customer_email, shipping_address, city, country, notes, stock_restored,
          created_at, updated_at
        ) VALUES (
          ?, ?, 'PENDING', 'CASH_ON_DELIVERY', 'PENDING',
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, 0,
          ?, ?
        )`,
        [
          orderId,
          orderNumber,
          subtotal,
          subtotal + calculateShipping(subtotal, currency), // COD total = subtotal + flat shipping
          currency,
          customer.name.trim(),
          customer.phone.trim(),
          customer.email?.trim() || "",
          customer.address.trim(),
          customer.city.trim(),
          customer.country.trim(),
          customer.notes?.trim() || "",
          now,
          now,
        ]
      );

      // 3. Insert order items
      for (const itemRecord of preparedItems) {
        await tx.run(
          `INSERT INTO order_items (
            id, order_id, product_id, product_name_en, product_name_ar,
            size, color_name_en, color_name_ar, quantity, price_per_unit, line_total
          ) VALUES (
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?
          )`,
          [
            itemRecord.id,
            itemRecord.order_id,
            itemRecord.product_id,
            itemRecord.product_name_en,
            itemRecord.product_name_ar,
            itemRecord.size,
            itemRecord.color_name_en,
            itemRecord.color_name_ar,
            itemRecord.quantity,
            itemRecord.price_per_unit,
            itemRecord.line_total,
          ]
        );
      }
    });

    const created = await this.getOrderByNumber(orderNumber);
    return created!;
  },

  async getOrders(query?: string, statusFilter?: string): Promise<OrderRecord[]> {
    const db = await getDb();
    let sql = "SELECT * FROM orders WHERE 1=1";
    const params: (string | number)[] = [];

    if (statusFilter && statusFilter !== "ALL") {
      sql += " AND status = ?";
      params.push(statusFilter);
    } else {
      // By default (when statusFilter is not specified or is "ALL"), exclude archived orders
      sql += " AND status != 'ARCHIVED'";
    }

    if (query && query.trim()) {
      const q = `%${query.trim()}%`;
      sql += " AND (order_number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)";
      params.push(q, q, q);
    }

    sql += " ORDER BY created_at DESC";

    const orders = await db.all<DbOrderRow>(sql, params);
    const allItems = await db.all<DbOrderItemRow>("SELECT * FROM order_items");

    return orders.map((ord) => {
      const items = allItems.filter((item) => item.order_id === ord.id);
      return mapOrderRows(ord, items);
    });
  },

  async getOrderById(id: string): Promise<OrderRecord | undefined> {
    const db = await getDb();
    const ord = await db.get<DbOrderRow>("SELECT * FROM orders WHERE id = ?", [id]);
    if (!ord) return undefined;

    const items = await db.all<DbOrderItemRow>("SELECT * FROM order_items WHERE order_id = ?", [id]);
    return mapOrderRows(ord, items);
  },

  async getOrderByNumber(orderNumber: string): Promise<OrderRecord | undefined> {
    const db = await getDb();
    const ord = await db.get<DbOrderRow>("SELECT * FROM orders WHERE order_number = ?", [orderNumber]);
    if (!ord) return undefined;

    const items = await db.all<DbOrderItemRow>("SELECT * FROM order_items WHERE order_id = ?", [ord.id]);
    return mapOrderRows(ord, items);
  },

  async updateOrderStatus(id: string, newStatus: OrderStatus): Promise<OrderRecord | undefined> {
    const ord = await this.getOrderById(id);
    if (!ord) return undefined;

    if (ord.status === newStatus) return ord;

    const allowed = ALLOWED_ORDER_TRANSITIONS[ord.status] || [];
    if (!allowed.includes(newStatus)) {
      throw new OrderTransitionError(ord.status, newStatus);
    }

    const now = new Date().toISOString();
    const db = await getDb();

    await db.transaction(async (tx) => {
      // Restore stock when order is CANCELLED or ARCHIVED
      if ((newStatus === "CANCELLED" || newStatus === "ARCHIVED") && !ord.stockRestored) {
        for (const item of ord.items) {
          await tx.run(
            `UPDATE product_stock
             SET quantity = quantity + ?
             WHERE product_id = ? AND size = ?`,
            [item.quantity, item.productId, item.size]
          );
        }
        await tx.run("UPDATE orders SET stock_restored = 1 WHERE id = ?", [id]);
      }

      const paymentStatus = newStatus === "DELIVERED" ? "PAID" : ord.paymentStatus;

      await tx.run(
        `UPDATE orders
         SET status = ?, payment_status = ?, updated_at = ?
         WHERE id = ?`,
        [newStatus, paymentStatus, now, id]
      );
    });

    return this.getOrderById(id);
  },

  async deleteOrderPermanently(id: string): Promise<boolean> {
    const db = await getDb();
    const ord = await this.getOrderById(id);
    if (!ord) return false;

    await db.transaction(async (tx) => {
      // Restore stock if not already restored
      if (!ord.stockRestored && ord.status !== "CANCELLED") {
        for (const item of ord.items) {
          await tx.run(
            `UPDATE product_stock
             SET quantity = quantity + ?
             WHERE product_id = ? AND size = ?`,
            [item.quantity, item.productId, item.size]
          );
        }
      }
      await tx.run("DELETE FROM order_items WHERE order_id = ?", [ord.id]);
      await tx.run("DELETE FROM orders WHERE id = ?", [ord.id]);
    });

    return true;
  },
};
