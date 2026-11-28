import { getSiteUrl, SITE_CONFIG } from "@/lib/config/site";

export const dynamic = "force-static";

export function GET() {
  const body = `# BADU

> BADU is a desert-inspired streetwear brand from Egypt. Heavyweight oversized hoodies with embroidered Arabic artwork, shaped by the road and the desert. Orders are placed on the website and paid cash on delivery. Serves Egypt, including Alexandria. Site languages: English and Arabic.

## Pages
- [Home](${getSiteUrl("/")}): brand story and featured hoodie
- [Store](${getSiteUrl("/store")}): all products and prices
- [The Journey Hoodie](${getSiteUrl("/products/badu-hoodie")}): heavyweight oversized hoodie, 350gsm
- [Sitemap](${getSiteUrl("/sitemap.xml")})

## Contact
- Instagram: ${SITE_CONFIG.instagram}
- TikTok: ${SITE_CONFIG.tiktok}
`;
  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
