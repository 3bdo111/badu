/**
 * Colorways that stay visible on the product page but cannot be ordered.
 * Keyed by product slug, then by color key (colorKeyFromName of the English
 * name). Remove a key here to make that color orderable again.
 */
const UNAVAILABLE_COLORS: Record<string, string[]> = {
  "badu-hoodie": ["black", "earth-brown"],
  "desert-x": ["black", "earth-brown"],
};

export function isColorAvailable(productSlug: string, colorKey: string): boolean {
  return !(UNAVAILABLE_COLORS[productSlug] ?? []).includes(colorKey);
}
