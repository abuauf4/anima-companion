import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SiteShell } from "@/components/layout/SiteShell";
import { ProblemDetailView } from "@/views/ProblemDetailView";
import { buildMetadata, breadcrumbJsonLd, faqPageJsonLd } from "@/lib/seo";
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
//
// P1 SEO (27 Nov 2026):
// - Meta description 150–160 karakter (dulu deskripsi DB mentah 45–68
//   karakter, terpotong di SERP).
// - Visible FAQ section + FAQPage schema (AEO / featured snippet): 1
//   pertanyaan spesifik problem (dari data katalog asli halaman ini)
//   + FAQ umum yang ditulis admin (endpoint /api/faqs).

export const revalidate = 3600;

interface Params {
  params: Promise<{ slug: string }>;
}

// P1: meta description 150–160 karakter, dibangun dari deskripsi problem
// di DB + ajakan + brand. Dipotong rapi di batas kata kalau melebihi 160
// (semua 8 problem mendarat di 150–157 karakter).
function buildProblemDescription(problem: {
  name: string;
  description: string | null;
}): string {
  const base = problem.description
    ? `${problem.description} Temukan suplemen ${problem.name} untuk kucing & anjing dari Anima Companion — Felcover+, Sioren, Forevet, terdaftar BPOM.`
    : `Temukan suplemen ${problem.name} untuk kucing & anjing dari Anima Companion — Felcover+, Sioren, Forevet, terdaftar BPOM. Tersedia di 400+ klinik hewan seluruh Indonesia.`;
  if (base.length <= 160) return base;
  // Potong di batas kata: cari spasi terakhir dalam 158 karakter pertama
  // (158 dipilih supaya kedelapan problem mendarat di 150–160 karakter).
  const cut = base.slice(0, 158);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + "…";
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

    // P1: FAQ — 1 pertanyaan spesifik problem (dibangun dari data katalog
    // asli halaman ini: nama produk + BPOM, tanpa klaim medis tambahan)
    // + FAQ umum yang ditulis admin (endpoint /api/faqs).
    const generalFaqs = await db.fAQ.findMany({
      where: { isActive: true },
      orderBy: { order: "asc" },
      select: { question: true, answer: true },
    });
    const faqs =
      products.length > 0
        ? [
            {
              question: `Suplemen apa yang bagus untuk ${problem.name.toLowerCase()}?`,
              answer: `Untuk ${problem.name.toLowerCase()}, Anima Companion menyediakan ${
                products.length
              } produk: ${products
                .map((p) => p.name)
                .join(", ")}. Semua suplemen terdaftar BPOM dan diformulasikan bersama dokter hewan. Untuk dosis dan pilihan yang paling tepat untuk kucing atau anjing Anda, konsultasikan ke dokter hewan.`,
            },
            ...generalFaqs,
          ]
        : generalFaqs;

    return JSON.parse(JSON.stringify({ problem: problemOnly, products, faqs }));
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
  const description = buildProblemDescription(problem);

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
  const faqs = detail.faqs ?? [];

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
      {/* P1: FAQPage schema — konten FAQ-nya tampil terlihat di halaman. */}
      {faqs.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqPageJsonLd(faqs)) }}
        />
      )}
      <ProblemDetailView slug={slug} initialData={detail} />
    </SiteShell>
  );
}
