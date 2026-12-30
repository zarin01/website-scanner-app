import { Accessibility, ExternalLink, Gauge, Search } from "lucide-react";
import type { ToolResult } from "@/lib/reports/review-assets";

const icons = { GTmetrix: Gauge, WAVE: Accessibility, "Search Atlas": Search };
const tones = {
  good: "bg-[#DCECEB] text-[#235873]",
  warn: "bg-amber-100 text-amber-800",
  bad: "bg-[#F35A5D] text-white",
};

export function ToolResultsPanel({ results }: { results: ToolResult[] }) {
  return (
    <section>
      <SectionHeading eyebrow="Step 1" title="Tool results" detail="GTmetrix, WAVE, and Search Atlas, straight from each tool." />

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {results.map((result) => {
          const Icon = icons[result.tool];

          return (
            <article key={result.tool} className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <header className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#DCECEB] text-[#235873]">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div>
                    <div className="font-heading text-lg font-bold text-[#304051]">{result.tool}</div>
                    <div className="text-xs text-slate-500">{result.area}</div>
                  </div>
                </div>
                {result.headline ? (
                  <div className="text-right">
                    <div className={`inline-flex min-w-12 justify-center rounded-lg px-3 py-1 text-2xl font-bold ${tones[result.headline.tone]}`}>
                      {result.headline.value}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{result.headline.label}</div>
                  </div>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
                    {result.connected ? "Connected" : "Not connected"}
                  </span>
                )}
              </header>

              {result.stats.length > 0 ? (
                <dl className="mt-4 grid grid-cols-2 gap-2">
                  {result.stats.map((stat) => (
                    <div key={stat.label} className="rounded-lg bg-slate-50 px-3 py-2">
                      <dt className="text-xs text-slate-500">{stat.label}</dt>
                      <dd className="font-semibold text-[#304051]">{stat.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}

              {result.items.length > 0 ? (
                <ul className="mt-3 space-y-1 text-sm text-slate-700">
                  {result.items.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F35A5D]" />
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}

              {result.setupNote ? <p className="mt-4 text-sm text-slate-500">{result.setupNote}</p> : null}

              <a
                href={result.href}
                target="_blank"
                rel="noreferrer"
                className="mt-auto inline-flex items-center gap-2 pt-4 text-sm font-semibold text-[#c2393c] hover:text-[#F35A5D]"
              >
                {result.linkLabel}
                <ExternalLink className="h-4 w-4" />
              </a>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function SectionHeading({ eyebrow, title, detail }: { eyebrow?: string; title: string; detail?: string }) {
  return (
    <div>
      {eyebrow ? <div className="text-xs font-semibold uppercase tracking-widest text-[#c2393c]">{eyebrow}</div> : null}
      <h2 className="font-heading text-2xl font-bold text-[#304051]">{title}</h2>
      {detail ? <p className="mt-1 text-sm text-slate-500">{detail}</p> : null}
    </div>
  );
}
