import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { withFindings } from "@/lib/storage/finding-archive";
import { getMaintenanceReview, type ReviewStatus } from "@/lib/reports/maintenance-review";
import { getScreenshotUrls, getToolLinks, getToolResults } from "@/lib/reports/review-assets";
import { buildReportSnapshot } from "@/lib/reports/snapshot";

export const dynamic = "force-dynamic";

const statusStyles: Record<ReviewStatus, { label: string; classes: string }> = {
  good: { label: "Good", classes: "bg-emerald-100 text-emerald-800" },
  needs_attention: { label: "Needs attention", classes: "bg-amber-100 text-amber-800" },
  issue: { label: "Issue", classes: "bg-red-100 text-red-800" },
  not_checked: { label: "Check by hand", classes: "bg-slate-100 text-slate-600" },
};

const severityStyles: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-800",
  HIGH: "bg-orange-100 text-orange-800",
  MEDIUM: "bg-amber-100 text-amber-800",
  LOW: "bg-emerald-100 text-emerald-800",
  INFO: "bg-slate-100 text-slate-600",
};

/** Print-friendly report. The PDF export renders this page with a headless browser. */
export default async function PrintReportPage({ params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const scan = withFindings(await prisma.scan.findUnique({
    where: { id: scanId },
    include: {
      project: { include: { client: true } },
      urls: { orderBy: { createdAt: "asc" } },
      findings: { orderBy: [{ category: "asc" }, { severity: "desc" }, { sortOrder: "asc" }] },
    },
  }));

  if (!scan) {
    notFound();
  }

  const snapshot = buildReportSnapshot(scan);
  const review = await getMaintenanceReview(scan.id);
  const screenshots = getScreenshotUrls(scan.findings);
  const website = scan.urls[0]?.finalUrl ?? snapshot.website;
  const metrics = getHeadlineMetrics(scan.findings);
  const toolLinks = getToolLinks(scan.findings, website);
  const toolResults = getToolResults(scan.findings, website);

  return (
    <main className="min-h-screen bg-white px-10 py-8 text-[13px] leading-relaxed text-slate-800 print:px-0 print:py-0">
      <style>{`@page { size: Letter; margin: 0.55in; } body { background: #fff; color: #1e293b; } .avoid-break { break-inside: avoid; }`}</style>

      <header className="flex items-start justify-between border-b-2 border-[#F35A5D] pb-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-[#c2393c]">Website Maintenance Review</div>
          <h1 className="mt-1 text-2xl font-bold text-[#304051]">{website}</h1>
          <div className="mt-1 text-slate-500">
            {snapshot.client ? `${snapshot.client} · ` : ""}
            Scanned {new Date(snapshot.scannedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
          </div>
        </div>
        <div className="text-right">
          <div className="text-4xl font-bold text-slate-900">{snapshot.overallScore}</div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Overall score / 100</div>
        </div>
      </header>

      <section className="avoid-break mt-5">
        <h2 className="text-lg font-bold text-[#304051]">Tool results</h2>
        <div className="mt-2 grid grid-cols-3 gap-3">
          {toolResults.map((result) => (
            <div key={result.tool} className="rounded-lg border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-[#304051]">{result.tool}</div>
                  <div className="text-xs text-slate-500">{result.area}</div>
                </div>
                {result.headline ? (
                  <div className="text-right">
                    <div className="text-2xl font-bold text-slate-900">{result.headline.value}</div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">{result.headline.label}</div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">Not connected</div>
                )}
              </div>
              {result.stats.length > 0 ? (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  {result.stats.map((stat) => (
                    <div key={stat.label} className="flex justify-between gap-2 border-b border-slate-100">
                      <dt className="text-slate-500">{stat.label}</dt>
                      <dd className="font-semibold text-slate-900">{stat.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {result.items.length > 0 ? (
                <ul className="mt-2 list-disc pl-4 text-xs text-slate-700">
                  {result.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : null}
              {result.connected ? null : (
                <p className="mt-2 text-xs text-slate-500">Run in {result.tool}: {result.href}</p>
              )}
            </div>
          ))}
        </div>
      </section>

      {metrics.length > 0 ? (
        <section className="avoid-break mt-5 grid grid-cols-4 gap-3">
          {metrics.map((metric) => (
            <div key={metric.label} className="rounded-lg border border-slate-200 p-3">
              <div className="text-xs uppercase tracking-wide text-slate-500">{metric.label}</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{metric.value}</div>
            </div>
          ))}
        </section>
      ) : null}

      {review ? (
        <>
          <section className="avoid-break mt-6 grid grid-cols-[1fr_auto] gap-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Summary</h2>
              <p className="mt-2">{review.overview}</p>
              <div className="mt-3 rounded-lg bg-slate-50 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Grunt test</div>
                <div className="mt-1 font-semibold text-slate-900">
                  {review.gruntTest.passes ? "Passes" : "Needs work"}: {review.gruntTest.whatTheyDo}
                </div>
                <p className="mt-1 text-slate-600">{review.gruntTest.notes}</p>
              </div>
            </div>
            <div className="flex items-end gap-2">
              {screenshots.desktop ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={screenshots.desktop} alt="Desktop" className="w-56 rounded border border-slate-200" />
              ) : null}
              {screenshots.mobile ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={screenshots.mobile} alt="Mobile" className="w-20 rounded border border-slate-200" />
              ) : null}
            </div>
          </section>

          {review.sections.map((section) => (
            <section key={section.title} className="mt-6">
              <h2 className="text-lg font-bold text-slate-900">{section.title}</h2>
              <table className="mt-2 w-full border-collapse">
                <tbody>
                  {section.items.map((item) => (
                    <tr key={item.criterion} className="avoid-break border-b border-slate-200 align-top">
                      <td className="w-56 py-2 pr-3 font-medium text-slate-900">{item.criterion}</td>
                      <td className="w-28 py-2 pr-3">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusStyles[item.status].classes}`}>
                          {statusStyles[item.status].label}
                        </span>
                      </td>
                      <td className="py-2 text-slate-700">{item.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}

          <section className="mt-6">
            <h2 className="text-lg font-bold text-slate-900">4. Recommendations</h2>
            <h3 className="mt-3 font-semibold text-emerald-800">✅ What&apos;s working well</h3>
            <ul className="mt-1 list-disc pl-5">
              {review.recommendations.workingWell.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <h3 className="mt-3 font-semibold text-amber-800">⚠ Recommended improvements</h3>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              {review.recommendations.improvements.map((item) => (
                <li key={item.title} className="avoid-break">
                  <span className="font-semibold text-slate-900">{item.title}</span>{" "}
                  <span className="text-xs uppercase text-slate-500">({item.priority} priority)</span>
                  <div className="text-slate-700">{item.detail}</div>
                </li>
              ))}
            </ol>
            <h3 className="mt-3 font-semibold text-sky-800">🚀 Future enhancement opportunities</h3>
            <ul className="mt-1 list-disc pl-5">
              {review.recommendations.futureOpportunities.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        </>
      ) : null}

      <section className="mt-8" style={{ breakBefore: "page" }}>
        <h2 className="text-lg font-bold text-slate-900">Detailed scan findings</h2>
        <p className="mt-1 text-slate-500">
          From the automated speed (GTmetrix/Lighthouse), accessibility (WAVE/Lighthouse), SEO, and browser checks.
        </p>
        {snapshot.sections.map((section) => {
          const findings = section.findings.filter((finding) => finding.severity !== "INFO").slice(0, 10);

          if (findings.length === 0) {
            return null;
          }

          return (
            <div key={section.category} className="mt-5">
              <h3 className="avoid-break flex items-baseline justify-between border-b border-slate-300 pb-1 text-base font-bold text-slate-900">
                {section.label}
                <span className="text-sm font-semibold text-slate-500">{section.score}/100</span>
              </h3>
              {findings.map((finding, index) => (
                <div key={`${finding.title}-${index}`} className="avoid-break border-b border-slate-100 py-2">
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${severityStyles[finding.severity]}`}>
                      {finding.severity}
                    </span>
                    <span className="font-semibold text-slate-900">{finding.title}</span>
                  </div>
                  <div className="mt-1 text-slate-700">{finding.description}</div>
                  <div className="mt-1 text-emerald-800">Fix: {finding.recommendation}</div>
                </div>
              ))}
            </div>
          );
        })}
      </section>

      <footer className="mt-8 border-t border-slate-200 pt-3 text-xs text-slate-500">
        Full tool reports: {toolLinks.map((link) => `${link.label} (${link.href})`).join(" · ")}
      </footer>
    </main>
  );
}

function getHeadlineMetrics(findings: { title: string; source: string; evidence: unknown }[]) {
  const metrics: { label: string; value: string }[] = [];
  const gtmetrix = findings.find((finding) => finding.source === "gtmetrix" && /^GTmetrix grade/.test(finding.title));

  if (gtmetrix) {
    metrics.push({ label: "GTmetrix grade", value: gtmetrix.title.replace("GTmetrix grade ", "") });
  }

  for (const [title, label] of [
    ["Lighthouse Performance score", "Performance"],
    ["Lighthouse Accessibility score", "Accessibility"],
    ["Lighthouse SEO score", "SEO"],
    ["Lighthouse Best Practices score", "Best practices"],
  ]) {
    const finding = findings.find((item) => item.title === title);
    const evidence = finding?.evidence as { score?: number } | undefined;

    if (typeof evidence?.score === "number") {
      metrics.push({ label, value: `${evidence.score}/100` });
    }
  }

  return metrics.slice(0, 4);
}
