import { ExternalLink, Sparkles } from "lucide-react";
import type { MaintenanceReview, ReviewStatus } from "@/lib/reports/maintenance-review";
import { ReviewActions } from "@/components/reports/review-actions";

const statusLabels: Record<ReviewStatus, { label: string; classes: string }> = {
  good: { label: "Good", classes: "border-emerald-300/30 bg-emerald-300/10 text-emerald-100" },
  needs_attention: { label: "Needs attention", classes: "border-amber-300/30 bg-amber-300/10 text-amber-100" },
  issue: { label: "Issue", classes: "border-red-300/30 bg-red-300/10 text-red-100" },
  not_checked: { label: "Check by hand", classes: "border-slate-300/20 bg-slate-300/10 text-slate-200" },
};

const priorityClasses = {
  high: "border-red-300/30 bg-red-300/10 text-red-100",
  medium: "border-amber-300/30 bg-amber-300/10 text-amber-100",
  low: "border-emerald-300/30 bg-emerald-300/10 text-emerald-100",
};

export type ToolLink = { label: string; detail: string; href: string };

export function MaintenanceReviewPanel({
  scanId,
  review,
  isProcessing,
  screenshots,
  toolLinks,
}: {
  scanId: string;
  review: MaintenanceReview | null;
  isProcessing: boolean;
  screenshots: { desktop?: string; mobile?: string };
  toolLinks: ToolLink[];
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-emerald-300/25 bg-[#18212c]">
      <div className="flex flex-col gap-3 border-b border-white/10 p-5 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-200">
            <Sparkles className="h-4 w-4" />
            Website Maintenance Review
          </div>
          <h2 className="mt-2 text-2xl font-semibold text-white">
            {review ? review.website : "Maintenance review"}
          </h2>
          {review ? (
            <p className="mt-1 text-xs text-slate-400">
              {review.generatedBy === "claude" ? `Written by AI (${review.model})` : "Automated draft"} ·{" "}
              {new Date(review.generatedAt).toLocaleString("en-US")}
            </p>
          ) : null}
        </div>
        {isProcessing ? null : <ReviewActions scanId={scanId} />}
      </div>

      <div className="space-y-5 p-5">
        {!review ? (
          <p className="text-sm leading-6 text-slate-300">
            {isProcessing
              ? "The review is written when the scan finishes."
              : "No review yet. Use Regenerate review to create one."}
          </p>
        ) : (
          <>
            {review.note ? (
              <div className="rounded-lg border border-amber-300/25 bg-amber-300/10 p-3 text-sm text-amber-50">
                {review.note}
              </div>
            ) : null}
            <p className="text-sm leading-6 text-slate-200">{review.overview}</p>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="rounded-lg border border-white/10 bg-slate-800/35 p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-cyan-200">Grunt test</div>
                <div className="mt-2 text-sm font-semibold text-white">
                  {review.gruntTest.passes ? "Passes" : "Needs work"}: {review.gruntTest.whatTheyDo}
                </div>
                <p className="mt-2 text-sm leading-6 text-slate-300">{review.gruntTest.notes}</p>
              </div>
              <ScreenshotPair screenshots={screenshots} />
            </div>

            {review.sections.map((section) => (
              <div key={section.title}>
                <h3 className="text-base font-semibold text-white">{section.title}</h3>
                <div className="mt-2 divide-y divide-white/5 rounded-lg border border-white/10">
                  {section.items.map((item) => (
                    <div key={item.criterion} className="grid gap-2 p-3 md:grid-cols-[260px_130px_minmax(0,1fr)]">
                      <div className="text-sm font-medium text-slate-100">{item.criterion}</div>
                      <div>
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusLabels[item.status].classes}`}>
                          {statusLabels[item.status].label}
                        </span>
                      </div>
                      <p className="text-sm leading-6 text-slate-300">{item.notes}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            <div>
              <h3 className="text-base font-semibold text-white">4. Recommendations</h3>
              <div className="mt-2 grid gap-3 lg:grid-cols-3">
                <RecommendationList title="✅ What's working well" items={review.recommendations.workingWell} />
                <div className="rounded-lg border border-white/10 bg-slate-800/35 p-4">
                  <div className="text-sm font-semibold text-white">⚠ Recommended improvements</div>
                  <div className="mt-3 space-y-3">
                    {review.recommendations.improvements.map((item) => (
                      <div key={item.title}>
                        <div className="flex items-start gap-2">
                          <span className={`mt-0.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${priorityClasses[item.priority]}`}>
                            {item.priority}
                          </span>
                          <span className="text-sm font-semibold text-slate-100">{item.title}</span>
                        </div>
                        <p className="mt-1 text-sm leading-6 text-slate-300">{item.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <RecommendationList title="🚀 Future enhancement opportunities" items={review.recommendations.futureOpportunities} />
              </div>
            </div>
          </>
        )}

        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Full reports in each tool</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {toolLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noreferrer"
                className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-slate-800/35 p-3 transition hover:bg-slate-700/50"
              >
                <div>
                  <div className="text-sm font-semibold text-white">{link.label}</div>
                  <div className="mt-1 text-xs leading-5 text-slate-400">{link.detail}</div>
                </div>
                <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function ScreenshotPair({ screenshots }: { screenshots: { desktop?: string; mobile?: string } }) {
  if (!screenshots.desktop && !screenshots.mobile) {
    return null;
  }

  return (
    <div className="flex items-end gap-3 rounded-lg border border-white/10 bg-slate-800/35 p-3">
      {screenshots.desktop ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={screenshots.desktop} alt="Desktop screenshot" className="min-w-0 flex-1 rounded border border-white/10" />
      ) : null}
      {screenshots.mobile ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={screenshots.mobile} alt="Mobile screenshot" className="w-24 rounded border border-white/10" />
      ) : null}
    </div>
  );
}

function RecommendationList({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-800/35 p-4">
      <div className="text-sm font-semibold text-white">{title}</div>
      <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-300">
        {items.length > 0 ? items.map((item) => <li key={item}>• {item}</li>) : <li>Nothing listed.</li>}
      </ul>
    </div>
  );
}
