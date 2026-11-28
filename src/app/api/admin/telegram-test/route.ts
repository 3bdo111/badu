import { NextResponse } from "next/server";
import { verifyAdminSession } from "@/lib/auth/admin-auth";
import { sendTelegramMessage } from "@/lib/notifications/order-notification";

// Admin-only. Posts a clearly marked test message to the order-alert group.
// Creates no order and touches no data. Used once to confirm the group receives alerts.
export async function POST() {
  const admin = await verifyAdminSession();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const result = await sendTelegramMessage(
    "TEST ONLY - not a real order.\nThis checks that BADU order alerts reach this group."
  );
  return NextResponse.json(result, { status: result.sent ? 200 : 502 });
}
