import type { Metadata } from "next";
import { SiteShell } from "@/components/layout/SiteShell";
import { ShopView } from "@/views/ShopView";
import { buildMetadata } from "@/lib/seo";

// /produk — shop listing with filters. Server component for SEO.
// ShopView (client) handles filter state via URLSearchParams.
export const metadata: Metadata = buildMetadata({
  // P1 SEO (27 Nov 2026): title 53 karakter (dulu "Produk — Anima Companion",
  // 24 karakter) + meta description 158 karakter (dulu 207, terpotong di SERP).
  title: "Suplemen & Vitamin Hewan Peliharaan",
  description:
    "Belanja suplemen & vitamin hewan peliharaan premium: Felcover+, Sioren, Forevet. Filter berdasarkan masalah, jenis hewan, dan brand — tersedia di 400+ klinik.",
  path: "/produk",
  keywords: [
    "beli suplemen kucing",
    "beli suplemen anjing",
    "belanja vitamin hewan",
    "Felcover+",
    "Sioren",
    "Forevet",
    "suplemen imun",
    "suplemen bulu",
    "suplemen pencernaan",
  ],
});

export default function ProdukPage() {
  return (
    <SiteShell>
      <ShopView />
    </SiteShell>
  );
}
