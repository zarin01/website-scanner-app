import { AlertTriangle, CheckCircle2, CircleHelp, Rocket, XCircle } from "lucide-react";
import type { MaintenanceReview, ReviewStatus } from "@/lib/reports/maintenance-review";
import { ReviewPending } from "@/components/reports/review-pending";
import { SectionHeading } from "@/components/reports/tool-results-panel";

const statusStyles: Record<ReviewStatus, { label: string; classes: string; icon: typeof CheckCircle2 }> = {
  good: { label: "Good", classes: "bg-[#DCECEB] text-[#235873]", icon: CheckCircle2 },
  needs_attention: { label: "Needs attention", classes: "bg-amber-100 text-amber-800", icon: AlertTriangle },
  issue: { label: "Issue", classes: "bg-red-100 text-[#c2393c]", icon: XCircle },
  not_checked: { label: "Check by hand", classes: "bg-slate-100 text-slate-600", icon: CircleHelp },
};

const priorityClasses = {
  high: "bg-red-100 text-[#c2393c]",
  medium: "bg-amber-100 text-amber-800",
  low: "bg-[#DCECEB] text-[#235873]",
};

export function MaintenanceReviewPanel({
  review,
  screenshots,
  reviewPending = false,
}: {
  review: MaintenanceReview | null;
  reviewPending?: boolean;
  screenshots: { desktop?: string; mobile?: string };
}) {
  return (
    <section>
      <SectionHeading
        eyebrow="Step 2"
        title="Website maintenance review"
        detail={
          review
            ? `${review.generatedBy === "claude" ? "Written by AI" : "Automated draft"} · ${new Date(review.generatedAt).toLocaleString("en-US")}`
            : undefined
        }
      />

      {!review && reviewPending ? (
        <ReviewPending />
      ) : !review ? (
        <p className="mt-4 rounded-xl border border-slate-200 bg-white p-5 text-slate-600">
          No review yet. Use Regenerate review at the top to create one.
        </p>
      ) : (
        <div className="mt-4 space-y-5">
          {review.note ? (
            <div className="rounded-lg border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900">{review.note}</div>
          ) : null}

          <div className="grid gap-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <p className="leading-7 text-slate-700">{review.overview}</p>
              <div className="mt-4 rounded-lg bg-[#DCECEB]/60 p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#235873]">Quick grunt test</div>
                <div className="mt-1 font-semibold text-[#304051]">
                  {review.gruntTest.passes ? "Passes" : "Needs work"}: {review.gruntTest.whatTheyDo}
                </div>
                <p className="mt-1 text-sm text-slate-600">{review.gruntTest.notes}</p>
              </div>
            </div>
            <ScreenshotPair screenshots={screenshots} />
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            {review.sections.map((section) => (
              <div key={section.title} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="font-heading text-lg font-bold text-[#304051]">{section.title}</h3>
                <ul className="mt-3 space-y-3">
                  {section.items.map((item) => {
                    const style = statusStyles[item.status];
                    const Icon = style.icon;

                    return (
                      <li key={item.criterion}>
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-sm font-semibold text-[#304051]">{item.criterion}</span>
                          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${style.classes}`}>
                            <Icon className="h-3.5 w-3.5" />
                            {style.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-sm leading-6 text-slate-500">{item.notes}</p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="font-heading text-lg font-bold text-[#304051]">4. Recommendations</h3>
            <div className="mt-4 grid gap-5 lg:grid-cols-3">
              <RecommendationList
                title="What's working well"
                icon={<CheckCircle2 className="h-5 w-5 text-[#235873]" />}
                items={review.recommendations.workingWell}
              />
              <div>
                <div className="flex items-center gap-2 font-semibold text-[#304051]">
                  <AlertTriangle className="h-5 w-5 text-amber-500" />
                  Recommended improvements
                </div>
                <ImprovementList items={review.recommendations.improvements.slice(0, 5)} />
                {review.recommendations.improvements.length > 5 ? (
                  <details className="group mt-3">
                    <summary className="cursor-pointer list-none text-sm font-semibold text-[#c2393c] marker:hidden [&::-webkit-details-marker]:hidden">
                      <span className="group-open:hidden">Show {review.recommendations.improvements.length - 5} more</span>
                      <span className="hidden group-open:inline">Show fewer</span>
                    </summary>
                    <div className="mt-3">
                      <ImprovementList items={review.recommendations.improvements.slice(5)} />
                    </div>
                  </details>
                ) : null}
              </div>
              <RecommendationList
                title="Future opportunities"
                icon={<Rocket className="h-5 w-5 text-[#F35A5D]" />}
                items={review.recommendations.futureOpportunities}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ScreenshotPair({ screenshots }: { screenshots: { desktop?: string; mobile?: string } }) {
  if (!screenshots.desktop && !screenshots.mobile) {
    return null;
  }

  return (
    <div className="flex items-end gap-3">
      {screenshots.desktop ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={screenshots.desktop} alt="Desktop screenshot" className="min-w-0 flex-1 rounded-lg border border-slate-200 shadow-sm" />
      ) : null}
      {screenshots.mobile ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={screenshots.mobile} alt="Mobile screenshot" className="w-24 rounded-lg border border-slate-200 shadow-sm" />
      ) : null}
    </div>
  );
}

function RecommendationList({ title, icon, items }: { title: string; icon: React.ReactNode; items: string[] }) {
  return (
    <div>
      <div className="flex items-center gap-2 font-semibold text-[#304051]">
        {icon}
        {title}
      </div>
      <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-600">
        {items.length > 0 ? items.map((item) => <li key={item}>• {item}</li>) : <li>Nothing listed.</li>}
      </ul>
    </div>
  );
}

function ImprovementList({ items }: { items: MaintenanceReview["recommendations"]["improvements"] }) {
  return (
    <ul className="mt-3 space-y-3">
      {items.map((item) => (
        <li key={item.title}>
          <div className="flex items-start gap-2">
            <span className={`mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${priorityClasses[item.priority]}`}>
              {item.priority}
            </span>
            <span className="text-sm font-semibold text-[#304051]">{item.title}</span>
          </div>
          <p className="mt-1 text-sm leading-6 text-slate-500">{item.detail}</p>
        </li>
      ))}
    </ul>
  );
}
