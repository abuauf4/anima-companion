import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SiteShell } from "@/components/layout/SiteShell";
import { ProblemDetailView } from "@/views/ProblemDetailView";
import { buildMetadata, breadcrumbJsonLd } from "@/lib/seo";
import { db } from "@/lib/db";

// /problem/[slug] — problem detail page with related products.
//
// P0 SEO (27 Nov 2026):
// - ISR (`revalidate` + `generateStaticParams`): pre-rendered + edge-cached
//   instead of dynamic per-request DB hits.
// - The server fetches the problem + its products (same shape as
//   /api/problems) and passes them to the client view as `initialData`,
//   so the H1 and the product list are in the server HTML — the client
//   view no longer fetches + shows skeletons on first paint. The client
//   fetch is kept only as a fallback when no initial data is passed.

export const revalidate = 3600;

interface Params {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  try {
    const problems = await db.problem.findMany({ select: { slug: true } });
    return problems.map((p) => ({ slug: p.slug }));
  } catch (e) {
    // DB unreachable at build time: pre-render nothing, pages fall back
    // to on-demand ISR on first request instead of failing the build.
    console.error("[problem/[slug]] generateStaticParams failed, falling back to dynamic:", e);
    return [];
  }
}

const fetchProblemDetail = cache(async (slug: string) => {
  try {
    const problem = await db.problem.findUnique({
      where: { slug },
      include: {
        products: {
          where: { product: { isActive: true } },
          include: {
            product: {
              include: {
                images: { take: 1, orderBy: { order: "asc" } },
                category: true,
                problems: { include: { problem: true } },
              },
            },
          },
        },
      },
    });

    if (!problem) return null;

    // Strip the join rows out of the problem object; products go top-level
    // (same shape as /api/problems returns).
    const { products: joinRows, ...problemOnly } = problem;
    const products = joinRows.map((p) => p.product);

    return JSON.parse(JSON.stringify({ problem: problemOnly, products }));
  } catch (e) {
    console.error(`[problem/[slug]] fetchProblemDetail failed for ${slug}:`, e);
    return null;
  }
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const detail = await fetchProblemDetail(slug);

  if (!detail) {
    return buildMetadata({
      title: "Kategori Tidak Ditemukan",
      description: "Kategori masalah kesehatan yang Anda cari tidak tersedia.",
      path: `/problem/${slug}`,
      noIndex: true,
    });
  }

  const problem = detail.problem;
  const description =
    problem.description?.slice(0, 160) ||
    `Temukan suplemen & vitamin hewan peliharaan untuk ${problem.name}.`;

  return buildMetadata({
    title: `${problem.name} — Suplemen untuk ${problem.name}`,
    description,
    path: `/problem/${problem.slug}`,
    keywords: [problem.name, `suplemen ${problem.name.toLowerCase()}`, `vitamin ${problem.name.toLowerCase()}`],
  });
}

export default async function ProblemDetailPage({ params }: Params) {
  const { slug } = await params;
  const detail = await fetchProblemDetail(slug);

  if (!detail) {
    notFound();
  }

  const problem = detail.problem;

  const breadcrumbs = breadcrumbJsonLd([
    { name: "Beranda", path: "/" },
    { name: "Shop by Problem", path: "/problem" },
    { name: problem.name, path: `/problem/${problem.slug}` },
  ]);

  return (
    <SiteShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs) }}
      />
      <ProblemDetailView slug={slug} initialData={detail} />
    </SiteShell>
  );
}
