import { Accessibility, FileDown, Gauge, Search, Sparkles } from "lucide-react";
import { RecentReviews } from "@/components/dashboard/recent-reviews";
import { ScanLauncher } from "@/components/dashboard/scan-launcher";
import { prisma } from "@/lib/db/prisma";
import { failStaleScans } from "@/lib/scanners/stale-scans";

export const dynamic = "force-dynamic";

const checks = [
  { label: "Speed", detail: "GTmetrix + Lighthouse", icon: Gauge },
  { label: "ADA / WCAG", detail: "WAVE + Lighthouse", icon: Accessibility },
  { label: "SEO", detail: "Metadata + indexing", icon: Search },
  { label: "AI review", detail: "Maintenance write-up", icon: Sparkles },
  { label: "PDF", detail: "Ready to send", icon: FileDown },
];


export default async function Home() {
  const recent = await getRecentScans();

  return (
    <main className="flex min-h-screen flex-col bg-[#f5f7f7] text-[#333]">
      <section className="bg-[linear-gradient(135deg,#304051_0%,#2b4a62_55%,#235873_100%)] text-white">
        <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
          <div className="flex items-center gap-2 font-heading text-xl font-bold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-md border-2 border-[#F35A5D] text-sm text-[#F35A5D]">
              W
            </span>
            Website Scanner
          </div>
        </header>

        <div className="mx-auto w-full max-w-6xl px-6 pb-16 pt-8 sm:pt-14">
          <h1 className="max-w-3xl font-heading text-4xl font-bold leading-tight sm:text-6xl">
            Website maintenance <span className="text-[#F35A5D]">reviews.</span>
          </h1>
          <p className="mt-4 max-w-xl text-lg text-white/80">
            Enter a client&apos;s website. Get speed, ADA, and SEO results with a written review and PDF.
          </p>
          <div className="mt-8">
            <ScanLauncher />
          </div>

          <ul className="mt-10 flex flex-wrap gap-2">
            {checks.map(({ label, detail, icon: Icon }) => (
              <li
                key={label}
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-sm"
              >
                <Icon className="h-4 w-4 text-[#F35A5D]" />
                <span className="font-semibold">{label}</span>
                <span className="text-white/60">{detail}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        <RecentReviews reviews={recent.reviews} total={recent.total} />
      </section>
    </main>
  );
}

async function getRecentScans() {
  try {
    await failStaleScans();
    const [scans, total] = await Promise.all([
      prisma.scan.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          urls: { orderBy: { createdAt: "asc" }, take: 1 },
          project: { include: { client: true } },
        },
      }),
      prisma.scan.count(),
    ]);

    return {
      total,
      reviews: scans.map((scan) => ({
        id: scan.id,
        status: scan.status,
        date: scan.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
        client: scan.project?.client?.name ?? null,
        website: (scan.urls[0]?.normalizedUrl ?? "Website").replace(/^https?:\/\//, "").replace(/\/$/, ""),
      })),
    };
  } catch {
    return { total: 0, reviews: [] };
  }
}
