import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SiteShell } from "@/components/layout/SiteShell";
import { ProductDetailView } from "@/views/ProductDetailView";
import { buildMetadata, productJsonLd, breadcrumbJsonLd } from "@/lib/seo";
import { db } from "@/lib/db";

// /produk/[slug] — product detail page.
//
// P0 SEO (27 Nov 2026):
// - ISR (`revalidate` + `generateStaticParams`): pages are pre-rendered
//   and served from the Vercel edge cache instead of hitting the DB on
//   every request (was `Cache-Control: private, no-cache`, TTFB ~1s+).
// - The server fetches the FULL product (same shape as /api/products) and
//   passes it to the client view as `initialData`, so the H1, price,
//   description and related products are in the server HTML — the client
//   view no longer fetches + shows a skeleton on first paint. The client
//   fetch is kept only as a fallback when no initial data is passed.
// - Metadata + JSON-LD reuse the same cached fetch (React `cache()`),
//   so metadata and page share one DB query per request.

export const revalidate = 3600;

interface Params {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  try {
    const products = await db.product.findMany({
      where: { isActive: true },
      select: { slug: true },
    });
    return products.map((p) => ({ slug: p.slug }));
  } catch (e) {
    // DB unreachable at build time: pre-render nothing, pages fall back
    // to on-demand ISR on first request instead of failing the build.
    console.error("[produk/[slug]] generateStaticParams failed, falling back to dynamic:", e);
    return [];
  }
}

const fetchProductDetail = cache(async (slug: string) => {
  try {
    const product = await db.product.findUnique({
      where: { slug },
      include: {
        images: { orderBy: { order: "asc" } },
        category: true,
        petTypes: { include: { petType: true } },
        problems: { include: { problem: true } },
        seller: {
          select: { id: true, name: true, slug: true, isVerified: true, rating: true, totalSales: true },
        },
        reviews: { orderBy: { createdAt: "desc" }, take: 20 },
        variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
      },
    });

    if (!product || !product.isActive) return null;

    const avgRating = product.reviews.length
      ? product.reviews.reduce((s, r) => s + r.rating, 0) / product.reviews.length
      : 0;

    // Related products: same category or shared problems (same as /api/products).
    const related = await db.product.findMany({
      where: {
        AND: [
          { id: { not: product.id } },
          { isActive: true },
          {
            OR: [
              { categoryId: product.categoryId },
              { problems: { some: { problemId: { in: product.problems.map((p) => p.problemId) } } } },
            ],
          },
        ],
      },
      include: {
        images: { take: 1, orderBy: { order: "asc" } },
        seller: { select: { id: true, name: true, slug: true, isVerified: true } },
      },
      take: 4,
    });

    // JSON round-trip: Date → ISO string, so the payload is serializable
    // for the client component (same shape the API returns as JSON).
    return JSON.parse(
      JSON.stringify({
        product: { ...product, avgRating, reviewCount: product.reviews.length },
        related,
      })
    );
  } catch (e) {
    console.error(`[produk/[slug]] fetchProductDetail failed for ${slug}:`, e);
    return null;
  }
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const detail = await fetchProductDetail(slug);

  if (!detail) {
    return buildMetadata({
      title: "Produk Tidak Ditemukan",
      description: "Produk yang Anda cari tidak tersedia.",
      path: `/produk/${slug}`,
      noIndex: true,
    });
  }

  const product = detail.product;
  const description =
    product.description?.slice(0, 160) ||
    "Suplemen & vitamin hewan peliharaan premium dari Anima Companion.";
  const image = product.images?.[0]?.url;

  return buildMetadata({
    title: product.name,
    description,
    path: `/produk/${product.slug}`,
    image: image || undefined,
    keywords: [product.name, product.brand, product.sku].filter(Boolean),
  });
}

export default async function ProductDetailPage({ params }: Params) {
  const { slug } = await params;
  const detail = await fetchProductDetail(slug);

  if (!detail) {
    notFound();
  }

  const product = detail.product;

  const jsonLd = productJsonLd({
    slug: product.slug,
    name: product.name,
    description: product.description?.slice(0, 500) || "",
    price: product.price,
    salePrice: product.salePrice,
    brand: product.brand,
    sku: product.sku,
    image: product.images?.[0]?.url,
    rating: product.rating,
    reviewCount: product.reviewCount,
    bpomNumber: product.bpomNumber,
    availability: product.stock > 0 ? "in stock" : "out of stock",
  });

  const breadcrumbs = breadcrumbJsonLd([
    { name: "Beranda", path: "/" },
    { name: "Produk", path: "/produk" },
    { name: product.name, path: `/produk/${product.slug}` },
  ]);

  return (
    <SiteShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs) }}
      />
      <ProductDetailView slug={slug} initialData={detail} />
    </SiteShell>
  );
}
