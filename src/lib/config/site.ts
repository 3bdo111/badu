export const SITE_CONFIG = {
  name: "BADU",
  shortName: "BADU",
  url: process.env.NEXT_PUBLIC_SITE_URL || "https://badu-liart.vercel.app",
  defaultTitle: {
    en: "BADU — Made for the Journey",
    ar: "بادو — اتعمل للرحلة",
  },
  defaultDescription: {
    en: "A modern desert-inspired hoodie shaped by the road, the desert, and the stories that travel with us.",
    ar: "هودي عصري مستوحى من الصحرا والطريق والحكايات اللي بتروح معانا في كل رحلة.",
  },
  ogImage: "/images/products/badu-hoodie/front-v6.jpg",
  instagram: "https://www.instagram.com/badu_hoodie",
  tiktok: "https://www.tiktok.com/@z25662",
  areaServed: ["Egypt", "Alexandria"],
};

/**
 * Returns absolute canonical URL for a given relative path.
 */
export function getSiteUrl(path: string = ""): string {
  if (/^https?:\/\//i.test(path)) return path;
  const baseUrl = SITE_CONFIG.url.replace(/\/+$/, "");
  const cleanPath = path ? (path.startsWith("/") ? path : `/${path}`) : "";
  return `${baseUrl}${cleanPath}`;
}
