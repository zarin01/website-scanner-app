import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  ExternalLink,
  Globe2,
  ListChecks,
  MonitorCog,
  Save,
  SearchCode,
  ShieldAlert,
} from "lucide-react";
import { MaintenanceReviewPanel } from "@/components/reports/maintenance-review-panel";
import { ScanLoadingScreen } from "@/components/scans/scan-loading-screen";
import { prisma } from "@/lib/db/prisma";
import { withFindings } from "@/lib/storage/finding-archive";
import { failStaleScans } from "@/lib/scanners/stale-scans";
import { getMaintenanceReview } from "@/lib/reports/maintenance-review";
import { getScreenshotUrls, getToolResults } from "@/lib/reports/review-assets";
import { SectionHeading, ToolResultsPanel } from "@/components/reports/tool-results-panel";
import { ReviewActions } from "@/components/reports/review-actions";
import {
  getScanFailurePresentation,
  sanitizeScanFailureText,
} from "@/lib/scanners/error-formatting";

export const dynamic = "force-dynamic";

const categoryLabels = {
  WEBSITE_UPDATES: "Needed Website Updates",
  FUNCTIONALITY: "Core Functionality",
  AI_OPPORTUNITIES: "AI Opportunities",
  ADA: "ADA Report",
  SPEED: "Speed Report",
  SEO: "SEO Report",
  SECURITY: "Security",
  TECHNICAL: "Technical",
  OTHER: "Other Issues",
};

const severityStyles = {
  INFO: "border-cyan-300/20 bg-cyan-300/10 text-cyan-100",
  LOW: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100",
  MEDIUM: "border-amber-300/20 bg-amber-300/10 text-amber-100",
  HIGH: "border-orange-300/20 bg-orange-300/10 text-orange-100",
  CRITICAL: "border-red-300/20 bg-red-300/10 text-red-100",
};

const attentionConfig = {
  URGENT: {
    label: "Urgent",
    color: "#f87171",
    classes: "border-red-300/30 bg-red-300/10 text-red-100",
  },
  HIGH: {
    label: "High",
    color: "#fb923c",
    classes: "border-orange-300/30 bg-orange-300/10 text-orange-100",
  },
  MEDIUM: {
    label: "Medium",
    color: "#fbbf24",
    classes: "border-amber-300/30 bg-amber-300/10 text-amber-100",
  },
  LOW: {
    label: "Low",
    color: "#34d399",
    classes: "border-emerald-300/30 bg-emerald-300/10 text-emerald-100",
  },
};

const attentionOrder = ["URGENT", "HIGH", "MEDIUM", "LOW"] as const;
const categoryOrder = [
  "WEBSITE_UPDATES",
  "FUNCTIONALITY",
  "AI_OPPORTUNITIES",
  "ADA",
  "SPEED",
  "SEO",
  "SECURITY",
  "TECHNICAL",
  "OTHER",
] as const;

const statusStyles = {
  QUEUED: "border-amber-300/25 bg-amber-300/10 text-amber-100",
  RUNNING: "border-cyan-300/25 bg-cyan-300/10 text-cyan-100",
  COMPLETED: "border-emerald-300/25 bg-emerald-300/10 text-emerald-100",
  FAILED: "border-red-300/25 bg-red-300/10 text-red-100",
  CANCELLED: "border-slate-300/25 bg-slate-300/10 text-slate-100",
};

const platformStatusStyles = {
  pass: "border-emerald-300/25 bg-emerald-300/10 text-emerald-50",
  warn: "border-amber-300/25 bg-amber-300/10 text-amber-50",
  fail: "border-red-300/25 bg-red-300/10 text-red-50",
};

type ReportFinding = {
  id: string;
  category: keyof typeof categoryLabels;
  severity: keyof typeof severityStyles;
  title: string;
  description: string;
  impact: string | null;
  recommendation: string | null;
  evidence: unknown;
  source: string;
};

type SavedReport = {
  id: string;
  title: string;
  summary: string | null;
  content: unknown;
  createdAt: Date;
  scan: {
    urls: {
      url: string;
      normalizedUrl: string;
    }[];
  };
};

type ScannedUrlSummary = {
  id: string;
  url: string;
  status: string;
};

type PlatformStatus = "pass" | "warn" | "fail";

type PlatformCard = {
  title: string;
  status: PlatformStatus;
  label: string;
  detail: string;
};

type PlatformSnapshot = PlatformCard[];

type WebsiteMetric = {
  label: string;
  value: string;
  detail?: string;
  status?: PlatformStatus;
};

type SectionRating = {
  category: keyof typeof categoryLabels;
  score: number;
  findingCount: number;
  attention: keyof typeof attentionConfig;
};

type ClientUpdateDriver = {
  label: string;
  title: string;
  detail: string;
  classes: string;
};

type JustificationFactor = {
  label: string;
  value: number;
  detail: string;
  classes: string;
};

type UpdateJustification = {
  score: number;
  label: string;
  detail: string;
  factors: JustificationFactor[];
};

type UrgentUpdatePreview = {
  attention: "URGENT" | "HIGH" | null;
  findings: ReportFinding[];
};

type PreviewEmbedStatus = {
  canEmbed: boolean;
  reason: string;
  detail: string;
  header?: string;
};

type FailedUrlSummary = {
  id: string;
  url: string;
  status: string;
  error: string | null;
};

export default async function ScanReportPage({
  params,
}: {
  params: Promise<{ scanId: string }>;
}) {
  const { scanId } = await params;
  await failStaleScans().catch(() => undefined);
  const scan = withFindings(await prisma.scan.findUnique({
    where: { id: scanId },
    include: {
      project: {
        include: {
          client: true,
        },
      },
      urls: {
        orderBy: { createdAt: "asc" },
      },
      findings: {
        orderBy: [{ category: "asc" }, { severity: "desc" }, { sortOrder: "asc" }],
      },
    },
  }));

  if (!scan) {
    notFound();
  }

  const rootUrl = scan.urls[0]?.normalizedUrl ?? scan.urls[0]?.url ?? "";
  const savedReports = rootUrl
    ? await prisma.report.findMany({
        where: {
          audience: "CLIENT",
          format: "HTML",
          scan: {
            urls: {
              some: {
                normalizedUrl: rootUrl,
              },
            },
          },
        },
        include: {
          scan: {
            include: {
              urls: {
                orderBy: { createdAt: "asc" },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 8,
      })
    : [];

  const groupedFindings = scan.findings.reduce(
    (groups, finding) => {
      groups[finding.category] ??= [];
      groups[finding.category].push(finding);
      return groups;
    },
    {} as Record<keyof typeof categoryLabels, typeof scan.findings>,
  );
  const orderedGroups = categoryOrder
    .filter((category) => groupedFindings[category]?.length > 0)
    .map((category) => ({
      category,
      findings: sortFindingsByAttention(groupedFindings[category]),
      score: getSectionScore(groupedFindings[category]),
    }))
    .sort((first, second) => {
      const scoreDifference = first.score - second.score;

      if (scoreDifference !== 0) {
        return scoreDifference;
      }

      return categoryOrder.indexOf(first.category) - categoryOrder.indexOf(second.category);
    });

  const isProcessing = scan.status === "QUEUED" || scan.status === "RUNNING";
  const platformSnapshot = getPlatformSnapshot(scan.findings);
  const websiteMetrics = getWebsiteMetrics(scan.findings);
  const previewUrl =
    scan.urls[0]?.finalUrl ?? scan.urls[0]?.normalizedUrl ?? scan.urls[0]?.url ?? "";
  const waveReportUrl = getWaveReportUrl(previewUrl);
  const maintenanceReview = await getMaintenanceReview(scan.id);
  const previewEmbedStatus = await getPreviewEmbedStatus(previewUrl);
  const sectionRatings = categoryOrder.map((category) => {
    const findings = groupedFindings[category] ?? [];

    return {
      category,
      score: getSectionScore(findings),
      findingCount: findings.length,
      attention: getPrimaryAttention(findings),
    };
  });
  const priorityFindings = getPriorityFindings(scan.findings);
  const overallScore = getOverallScore(sectionRatings);
  const attentionSummary = getAttentionSummary(scan.findings);
  const clientDrivers = getClientUpdateDrivers(scan.findings);
  const updateJustification = getUpdateJustification(scan.findings);
  const failedUrls = scan.urls
    .filter((url) => url.status === "FAILED")
    .map((url) => ({
      id: url.id,
      url: url.finalUrl ?? url.normalizedUrl ?? url.url,
      status: url.status,
      error: url.error,
    }));

  if (isProcessing) {
    const urlsDone = scan.urls.filter((url) => url.status === "COMPLETED" || url.status === "FAILED").length;

    return (
      <ScanLoadingScreen
        website={previewUrl.replace(/^https?:\/\//, "").replace(/\/$/, "") || undefined}
        phase={
          scan.status === "QUEUED"
            ? "starting"
            : scan.urls.length > 0 && urlsDone === scan.urls.length
              ? "writing"
              : "checking"
        }
        startedAt={(scan.startedAt ?? scan.createdAt).toISOString()}
        urlsDone={urlsDone}
        urlsTotal={scan.urls.length}
      />
    );
  }

  const screenshots = getScreenshotUrls(scan.findings);
  const siteName = previewUrl.replace(/^https?:\/\//, "").replace(/\/$/, "") || "Website";
  const findingCount = scan.findings.filter((finding) => finding.severity !== "INFO").length;

  return (
    <main className="min-h-screen bg-[#f5f7f7] text-[#333]">
      <header className="bg-[linear-gradient(135deg,#304051_0%,#2b4a62_55%,#235873_100%)] text-white">
        <div className="mx-auto w-full max-w-7xl px-6 pb-8 pt-6">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-medium text-white/60 transition hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            New review
          </Link>

          <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex items-center gap-5">
              <HeaderScore score={overallScore} />
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase tracking-widest text-[#F35A5D]">Maintenance review</div>
                <h1 className="mt-1 break-words font-heading text-3xl font-bold sm:text-4xl">{siteName}</h1>
                <p className="mt-1 text-sm text-white/60">
                  {scan.project?.client?.name ? `${scan.project.client.name} · ` : ""}
                  Scanned {formatDate(scan.createdAt)} · {findingCount} item{findingCount === 1 ? "" : "s"} to look at
                </p>
              </div>
            </div>
            <ReviewActions scanId={scan.id} />
          </div>

          <ul className="mt-6 flex flex-wrap gap-2">
            {[...sectionRatings]
              .sort((first, second) => first.score - second.score)
              .map((rating) => (
                <li
                  key={rating.category}
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-sm"
                >
                  <span className={`h-2 w-2 rounded-full ${rating.score >= 85 ? "bg-[#DCECEB]" : rating.score >= 65 ? "bg-amber-300" : "bg-[#F35A5D]"}`} />
                  {categoryLabels[rating.category]}
                  <span className="font-semibold">{rating.score}</span>
                </li>
              ))}
          </ul>
        </div>
      </header>

      <div className="mx-auto w-full max-w-7xl space-y-10 px-6 py-8">
        <ScanFailurePanel failedUrls={failedUrls} scanStatus={scan.status} />
        <ToolResultsPanel results={getToolResults(scan.findings, previewUrl)} />
        <MaintenanceReviewPanel
          review={maintenanceReview}
          screenshots={screenshots}
          reviewPending={
            !maintenanceReview &&
            scan.status === "COMPLETED" &&
            finishedRecently(scan.finishedAt ?? scan.createdAt)
          }
        />
        <LiveSitePreview previewUrl={previewUrl} embedStatus={previewEmbedStatus} screenshot={screenshots.desktop} />

        <section>
          <SectionHeading
            eyebrow="Everything else"
            title="Full scan details"
            detail="Every check the app ran, grouped by area. Open a section to see the findings and fixes."
          />
          <div className="mt-4 overflow-hidden rounded-xl bg-[#304051] p-3 text-slate-100 sm:p-4">
            <div className="space-y-3">
              <DetailsSection title="Site metrics and platform" meta={`${websiteMetrics.length} metrics`}>
                <div className="space-y-5">
                  <WebsiteMetricsPanel metrics={websiteMetrics} />
                  <PlatformSnapshotCards snapshot={platformSnapshot} />
                </div>
              </DetailsSection>
              <DetailsSection title="Client brief and the case for updates" meta={`${priorityFindings.length} priority items`}>
                <ReportHero
                  projectName={scan.project?.name ?? "Website scan"}
                  clientName={scan.project?.client?.name}
                  urlCount={scan.urls.length}
                  status={scan.status}
                  previewUrl={previewUrl}
                  previewEmbedStatus={previewEmbedStatus}
                  overallScore={overallScore}
                  attentionSummary={attentionSummary}
                  priorityFindings={priorityFindings}
                  findings={scan.findings}
                  clientDrivers={clientDrivers}
                  updateJustification={updateJustification}
                  isProcessing={isProcessing}
                  scannedUrls={scan.urls}
                  scanId={scan.id}
                  savedReports={savedReports}
                />
              </DetailsSection>
              {orderedGroups.map(({ category, findings }) => {
                const issues = findings.filter((finding) => finding.severity !== "INFO").length;
                const rating = sectionRatings.find((item) => item.category === category);

                return (
                  <DetailsSection
                    key={category}
                    title={categoryLabels[category]}
                    meta={`${rating ? `${rating.score}/100 · ` : ""}${issues} issue${issues === 1 ? "" : "s"}`}
                  >
                    {category === "WEBSITE_UPDATES" ? (
                      <WebsiteUpdatesSection findings={findings} urlCount={scan.urls.length} />
                    ) : (
                      <GenericFindingSection
                        category={category}
                        findings={findings}
                        waveReportUrl={category === "ADA" ? waveReportUrl : null}
                        waveTargetUrl={category === "ADA" ? previewUrl : null}
                      />
                    )}
                  </DetailsSection>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function HeaderScore({ score }: { score: number }) {
  const color = score >= 85 ? "#DCECEB" : score >= 65 ? "#fcd34d" : "#F35A5D";
  const circumference = 2 * Math.PI * 34;

  return (
    <div className="relative h-20 w-20 shrink-0" title="Overall score">
      <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90">
        <circle cx="40" cy="40" r="34" fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="7" />
        <circle
          cx="40"
          cy="40"
          r="34"
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * circumference} ${circumference}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold leading-none">{score}</span>
        <span className="text-[10px] text-white/60">/ 100</span>
      </div>
    </div>
  );
}

function DetailsSection({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <details className="group rounded-lg border border-white/10 bg-[#273647]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 marker:hidden [&::-webkit-details-marker]:hidden">
        <span className="font-heading text-base font-bold text-white">{title}</span>
        <span className="flex shrink-0 items-center gap-3">
          {meta ? <span className="text-xs text-white/60">{meta}</span> : null}
          <ChevronDown className="h-4 w-4 text-white/60 transition group-open:rotate-180" />
        </span>
      </summary>
      <div className="border-t border-white/10 p-4">{children}</div>
    </details>
  );
}

function LiveSitePreview({
  previewUrl,
  embedStatus,
  screenshot,
}: {
  previewUrl: string;
  embedStatus: PreviewEmbedStatus;
  screenshot?: string;
}) {
  if (!previewUrl) {
    return null;
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeading eyebrow="Step 3" title="Live site" detail={previewUrl} />
        <a
          href={previewUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-[#304051] transition hover:border-[#F35A5D]"
        >
          Open in a new tab
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>
      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex h-8 items-center gap-1.5 border-b border-slate-200 bg-slate-100 px-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[#F35A5D]" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#DCECEB]" />
        </div>
        {embedStatus.canEmbed ? (
          <iframe
            title="Live website preview"
            src={previewUrl}
            className="h-[560px] w-full bg-white"
            loading="lazy"
            referrerPolicy="no-referrer"
            sandbox="allow-forms allow-popups allow-same-origin allow-scripts"
          />
        ) : (
          <div className="relative">
            {screenshot ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={screenshot} alt="Screenshot of the website" className="max-h-[560px] w-full object-cover object-top" />
            ) : (
              <div className="h-60 bg-slate-50" />
            )}
            <p className="absolute bottom-3 left-3 rounded-lg bg-[#304051]/90 px-3 py-2 text-xs text-white">
              This site doesn&apos;t allow being shown inside other pages, so this is a screenshot from the scan.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function ReportHero({
  projectName,
  clientName,
  urlCount,
  status,
  previewUrl,
  previewEmbedStatus,
  overallScore,
  attentionSummary,
  priorityFindings,
  findings,
  clientDrivers,
  updateJustification,
  isProcessing,
  scannedUrls,
  scanId,
  savedReports,
}: {
  projectName: string;
  clientName?: string | null;
  urlCount: number;
  status: keyof typeof statusStyles;
  previewUrl: string;
  previewEmbedStatus: PreviewEmbedStatus;
  overallScore: number;
  attentionSummary: Record<keyof typeof attentionConfig, number>;
  priorityFindings: ReportFinding[];
  findings: ReportFinding[];
  clientDrivers: ClientUpdateDriver[];
  updateJustification: UpdateJustification;
  isProcessing: boolean;
  scannedUrls: ScannedUrlSummary[];
  scanId: string;
  savedReports: SavedReport[];
}) {
  const topFinding = priorityFindings[0];
  const issueCount = Object.values(attentionSummary).reduce(
    (total, count) => total + count,
    0,
  );
  const previewExamples = getPreviewExamples(priorityFindings);
  const urgentPreview = getUrgentUpdatePreview(findings);

  return (
    <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_460px]">
      <div className="rounded-lg border border-white/10 bg-[#273647] p-5 shadow-xl shadow-slate-950/20">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-[#F35A5D]">Scan Report</p>
              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${statusStyles[status]}`}
              >
                {status === "COMPLETED" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : status === "FAILED" ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <Clock3 className="h-3.5 w-3.5" />
                )}
                {status}
              </div>
            </div>
            <UrgentUpdatePreviewPanel preview={urgentPreview} />
            <h1 className="mt-3 text-3xl font-semibold text-white">{projectName}</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
              {urlCount} URL{urlCount === 1 ? "" : "s"} scanned.
              {clientName ? ` Client: ${clientName}.` : ""} Start with the highest
              attention items, then retest after updates.
            </p>
          </div>
          <br />
          <div className="flex items-center gap-4 rounded-lg mt-8 border border-white/10 bg-slate-800/35 p-3">
            <MiniScoreCircle
              score={overallScore}
              attention={getAttentionFromScore(overallScore)}
            />
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Overall
              </div>
              <div className="mt-1 text-sm leading-5 text-slate-200">
                {issueCount > 0
                  ? `${issueCount} issue${issueCount === 1 ? "" : "s"} ranked by risk`
                  : isProcessing
                    ? "Scan is still collecting findings"
                    : "No major issues found yet"}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          {attentionOrder.map((attention) => (
            <div
              key={attention}
              className={`rounded-lg border px-3 py-2 ${attentionConfig[attention].classes}`}
            >
              <div className="text-xl font-semibold">{attentionSummary[attention]}</div>
              <div className="text-xs font-medium opacity-80">
                {attentionConfig[attention].label} priority
              </div>
            </div>
          ))}
        </div>

        <UpdateJustificationPanel updateJustification={updateJustification} />

        {clientDrivers.length > 0 ? (
          <ReportAccordion
            title="Reasons to approve the update"
            meta={`${clientDrivers.length} reason${clientDrivers.length === 1 ? "" : "s"}`}
          >
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {clientDrivers.map((driver) => (
                <div key={driver.title} className={`rounded-lg border p-3 ${driver.classes}`}>
                  <div className="text-xs font-semibold uppercase tracking-wide opacity-75">
                    {driver.label}
                  </div>
                  <div className="mt-2 text-sm font-semibold text-white">
                    {driver.title}
                  </div>
                  <p className="mt-2 text-xs leading-5 opacity-85">{driver.detail}</p>
                </div>
              ))}
            </div>
          </ReportAccordion>
        ) : null}

        <ReportAccordion
          title="Major issues to update first"
          icon={<ListChecks className="h-4 w-4 text-emerald-300" />}
          meta={
            priorityFindings.length > 0
              ? `${priorityFindings.length} priority item${priorityFindings.length === 1 ? "" : "s"}`
              : "No priority items"
          }
        >
          {priorityFindings.length > 0 ? (
            <div className="grid gap-3">
              {priorityFindings.map((finding) => (
                <article
                  key={finding.id}
                  className="rounded-lg border border-white/10 bg-[#304051] p-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                        {categoryLabels[finding.category]}
                      </div>
                      <h2 className="mt-1 text-base font-semibold text-white">
                        {finding.title}
                      </h2>
                    </div>
                    <span
                      className={`inline-flex w-fit rounded-full border px-2.5 py-1 text-xs font-semibold ${severityStyles[finding.severity]}`}
                    >
                      {finding.severity}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-slate-300">
                    {getFindingDescription(finding)}
                  </p>
                  <div className="mt-3 grid gap-3 lg:grid-cols-2">
                    {getFindingImpact(finding) ? (
                      <div className="rounded-lg border border-sky-300/20 bg-sky-300/10 p-3">
                        <div className="text-xs font-semibold uppercase tracking-wide text-sky-200">
                          Why it matters
                        </div>
                        <p className="mt-2 text-sm leading-6 text-sky-50">
                          {getFindingImpact(finding)}
                        </p>
                      </div>
                    ) : null}
                    <div className="rounded-lg border border-emerald-300/20 bg-emerald-300/10 p-3">
                      <div className="text-xs font-semibold uppercase tracking-wide text-emerald-200">
                        What to update
                      </div>
                      <p className="mt-2 text-sm leading-6 text-emerald-50">
                        {getFindingRecommendation(finding)}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-white/10 bg-[#304051] p-4 text-sm leading-6 text-slate-300">
              {isProcessing
                ? "The scan is still running. Major issues will appear here as findings are saved."
                : "No high-priority issues were saved for this scan."}
            </div>
          )}
        </ReportAccordion>

        {topFinding ? (
          <p className="mt-4 text-sm leading-6 text-slate-400">
            First focus: <span className="font-semibold text-white">{topFinding.title}</span>.
            This is the clearest starting point because it has the highest current
            attention level in the report.
          </p>
        ) : null}
      </div>

      <div className="space-y-4">
        <WebsitePreviewPanel
          previewUrl={previewUrl}
          previewEmbedStatus={previewEmbedStatus}
          previewExamples={previewExamples}
        />
        <ScannedUrlsPanel urls={scannedUrls} />
        <ScanDepthPanel />
        <SaveReportPanel scanId={scanId} savedReports={savedReports} />
      </div>
    </div>
  );
}

function UrgentUpdatePreviewPanel({
  preview,
}: {
  preview: UrgentUpdatePreview;
}) {
  const hasFindings = preview.findings.length > 0;
  const label = preview.attention
    ? attentionConfig[preview.attention].label
    : "No urgent";

  return (
    <details className="group mb-4 mt-3 max-w-4xl overflow-hidden rounded-lg border border-cyan-300/25 bg-[#263445] text-slate-100 shadow-[0_0_34px_rgba(34,211,238,0.16)]">
      <summary className="grid cursor-pointer list-none gap-3 marker:hidden sm:grid-cols-[1fr_auto] sm:items-center [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-stretch">
          <div className="w-1 shrink-0 animate-pulse bg-[linear-gradient(180deg,#22d3ee,#98c5b4,#d2d2d2)]" />
          <div className="min-w-0 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-cyan-300 px-2.5 py-1 text-[11px] font-semibold uppercase text-slate-950">
                Client Brief
              </span>
              <span className="rounded-full border border-amber-300/40 bg-amber-300/10 px-2.5 py-1 text-[11px] font-semibold uppercase text-amber-100">
                {hasFindings
                  ? `${preview.findings.length} ${label.toLowerCase()} item${preview.findings.length === 1 ? "" : "s"}`
                  : "No urgent or high items"}
              </span>
            </div>
            <div className="mt-3 text-xl font-semibold leading-7 text-white">
              Urgent Update Preview
            </div>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-300">
              A short approval-ready brief that explains what is broken, what gets
              updated, and why the work matters.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-white/10 px-4 pb-4 sm:border-l sm:border-t-0 sm:p-4">
          <span className="inline-flex h-11 items-center rounded-lg bg-cyan-300 px-4 text-sm font-semibold text-slate-950 shadow-[0_0_24px_rgba(34,211,238,0.22)] transition group-open:bg-cyan-200">
            View Brief
          </span>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-[#304051] text-cyan-100 shadow-sm">
            <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
          </span>
        </div>
      </summary>

      <div className="border-t border-white/10 bg-[#1f2b38]/70 p-4">
        {hasFindings ? (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-lg border border-white/10 bg-[#304051] p-3 sm:grid-cols-3">
              <div>
                <div className="text-[11px] font-semibold uppercase text-cyan-200/80">
                  Priority
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  {label} updates first
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-emerald-200/80">
                  Client angle
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  Risk, trust, and usability
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase text-amber-200/80">
                  Next step
                </div>
                <div className="mt-1 text-sm font-semibold text-white">
                  Approve and retest
                </div>
              </div>
            </div>

            <ol className="space-y-4">
              {preview.findings.map((finding, index) => (
                <li
                  key={finding.id}
                  className="grid gap-3 border-l-2 border-cyan-300/60 pl-4 sm:grid-cols-[44px_1fr]"
                >
                  <div className="grid h-10 w-10 place-items-center rounded-full bg-cyan-300 text-sm font-semibold text-slate-950 shadow-[0_0_18px_rgba(34,211,238,0.22)]">
                    {index + 1}
                  </div>
                  <article className="rounded-lg border border-white/10 bg-[#273647] p-4 shadow-sm">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="text-[11px] font-semibold uppercase text-slate-400">
                          {categoryLabels[finding.category]}
                        </div>
                        <h2 className="mt-1 text-lg font-semibold leading-6 text-white">
                          {finding.title}
                        </h2>
                      </div>
                      <span className="w-fit rounded-full border border-orange-300/30 bg-orange-300/10 px-2.5 py-1 text-xs font-semibold text-orange-100">
                        {finding.severity}
                      </span>
                    </div>

                    <div className="mt-4 divide-y divide-white/10 overflow-hidden rounded-lg border border-white/10 md:grid md:grid-cols-3 md:divide-x md:divide-y-0">
                      <div className="bg-red-300/10 p-3">
                        <div className="text-xs font-semibold uppercase text-red-200">
                          Issue
                        </div>
                        <p className="mt-2 text-sm leading-6 text-red-50">
                          {getFindingDescription(finding)}
                        </p>
                      </div>
                      <div className="bg-emerald-300/10 p-3">
                        <div className="text-xs font-semibold uppercase text-emerald-200">
                          How it gets updated
                        </div>
                        <p className="mt-2 text-sm leading-6 text-emerald-50">
                          {getFindingRecommendation(finding)}
                        </p>
                      </div>
                      <div className="bg-sky-300/10 p-3">
                        <div className="text-xs font-semibold uppercase text-sky-200">
                          Why it matters
                        </div>
                        <p className="mt-2 text-sm leading-6 text-sky-50">
                          {getFindingImpact(finding) ??
                            "This update reduces risk and gives visitors a cleaner, more reliable experience."}
                        </p>
                      </div>
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <div className="rounded-lg border border-white/10 bg-[#304051] p-4">
            <div className="text-sm font-semibold text-white">
              No urgent approval items found
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              No urgent or high-priority updates were detected. Review the section
              ratings and detailed findings below for lower-priority cleanup.
            </p>
          </div>
        )}
      </div>
    </details>
  );
}

function ScanFailurePanel({
  failedUrls,
  scanStatus,
}: {
  failedUrls: FailedUrlSummary[];
  scanStatus: keyof typeof statusStyles;
}) {
  if (failedUrls.length === 0) {
    return null;
  }

  const title =
    scanStatus === "FAILED" ? "Scan needs attention" : "Some URLs need attention";

  return (
    <section className="rounded-lg border border-red-300/25 bg-red-300/10 p-5 text-red-50">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-red-100">
            <AlertTriangle className="h-4 w-4" />
            {title}
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-red-50/80">
            {failedUrls.length} URL{failedUrls.length === 1 ? "" : "s"} could not
            finish cleanly. The technical details are logged on the server, while
            this report shows the practical next step.
          </p>
        </div>
        <div className="rounded-full border border-red-200/30 px-3 py-1 text-xs font-semibold text-red-100">
          {failedUrls.length} failed
        </div>
      </div>

      <div className="mt-4 grid gap-3">
        {failedUrls.map((url) => (
          <div
            key={url.id}
            className="rounded-lg border border-red-200/20 bg-[#304051] p-4"
          >
            <div className="break-words text-sm font-semibold text-white">
              {url.url}
            </div>
            <p className="mt-2 text-sm leading-6 text-red-50/80">
              {sanitizeScanFailureText(url.error)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ReportAccordion({
  title,
  icon,
  meta,
  children,
}: {
  title: string;
  icon?: ReactNode;
  meta?: string;
  children: ReactNode;
}) {
  return (
    <details className="group mt-5 rounded-lg border border-white/10 bg-slate-800/30">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 marker:hidden [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-white">
          {icon}
          <span className="truncate">{title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {meta ? (
            <span className="rounded-full border border-white/10 bg-[#304051] px-2.5 py-1 text-xs font-semibold text-slate-300">
              {meta}
            </span>
          ) : null}
          <ChevronDown className="h-4 w-4 text-slate-400 transition group-open:rotate-180" />
        </div>
      </summary>
      <div className="border-t border-white/10 p-4 pt-3">{children}</div>
    </details>
  );
}

function UpdateJustificationPanel({
  updateJustification,
}: {
  updateJustification: UpdateJustification;
}) {
  return (
    <div className="mt-5 rounded-lg border border-white/10 bg-slate-800/30 p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="text-sm font-semibold text-white">
            Update justification score
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
            {updateJustification.detail}
          </p>
        </div>
        <div className="shrink-0 rounded-lg border border-emerald-300/25 bg-emerald-300/10 px-4 py-3 text-center text-emerald-50">
          <div className="text-2xl font-semibold">{updateJustification.score}</div>
          <div className="text-xs font-semibold uppercase tracking-wide opacity-75">
            {updateJustification.label}
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {updateJustification.factors.map((factor) => (
          <div key={factor.label} className={`rounded-lg border p-3 ${factor.classes}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold text-white">{factor.label}</div>
              <div className="text-sm font-semibold">{factor.value}/100</div>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-current"
                style={{ width: `${factor.value}%` }}
              />
            </div>
            <p className="mt-2 text-xs leading-5 opacity-85">{factor.detail}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScannedUrlsPanel({ urls }: { urls: ScannedUrlSummary[] }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#273647] p-4">
      <h2 className="text-sm font-semibold text-white">Scanned URLs</h2>
      <div className="mt-4 space-y-3">
        {urls.map((url) => (
          <div
            key={url.id}
            className="rounded-lg border border-white/10 bg-slate-800/35 p-3"
          >
            <div className="flex items-start gap-2">
              <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
              <div className="min-w-0">
                <p className="break-words text-sm text-slate-200">{url.url}</p>
                <p className="mt-1 text-xs text-slate-500">{url.status}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScanDepthPanel() {
  return (
    <div className="rounded-lg border border-white/10 bg-[#273647] p-4 text-sm leading-6 text-slate-400">
      <span className="font-semibold text-white">Current scan depth: </span>
      local baseline checks for website updates, conversion tracking, lead
      actions, AI opportunities, ADA markup, speed signals, SEO, trust signals,
      email DNS, sensitive files, security headers, robots, and sitemap.
    </div>
  );
}

function WebsitePreviewPanel({
  previewUrl,
  previewEmbedStatus,
  previewExamples,
}: {
  previewUrl: string;
  previewEmbedStatus: PreviewEmbedStatus;
  previewExamples: string[];
}) {
  if (!previewUrl) {
    return null;
  }

  return (
    <aside className="rounded-lg border border-white/10 bg-[#273647] p-4 shadow-xl shadow-slate-950/20">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Globe2 className="h-4 w-4 text-cyan-300" />
            Website Preview
          </div>
          <p className="mt-1 break-words text-xs leading-5 text-slate-400">
            {previewUrl}
          </p>
        </div>
        <a
          href={previewUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-slate-800/40 text-slate-200 transition hover:bg-slate-700/60"
          aria-label="Open website in new tab"
        >
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      <div className="mt-4 overflow-hidden rounded-lg border border-white/10 bg-white">
        <div className="flex h-8 items-center gap-1 border-b border-slate-200 bg-slate-100 px-3">
          <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        </div>
        <div className="relative min-h-[330px]">
          {previewEmbedStatus.canEmbed ? (
            <iframe
              title="Scanned website preview"
              src={previewUrl}
              className="h-[330px] w-full bg-white"
              loading="lazy"
              referrerPolicy="no-referrer"
              sandbox="allow-forms allow-popups allow-same-origin allow-scripts"
            />
          ) : (
            <div className="flex min-h-[330px] flex-col justify-between bg-[linear-gradient(180deg,#f8fafc_0%,#dbeafe_100%)] p-5 text-slate-900">
              <div>
                <div className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white/80 px-3 py-2 text-sm font-semibold text-slate-900">
                  <ShieldAlert className="h-4 w-4 text-amber-600" />
                  Live preview blocked
                </div>
                <h3 className="mt-5 text-2xl font-semibold text-slate-950">
                  This website does not allow embeds
                </h3>
                <p className="mt-3 text-sm leading-6 text-slate-700">
                  {previewEmbedStatus.detail}
                </p>
                {previewEmbedStatus.header ? (
                  <code className="mt-4 block rounded-lg border border-slate-300 bg-white/80 px-3 py-2 text-xs leading-5 text-slate-700">
                    {previewEmbedStatus.header}
                  </code>
                ) : null}
              </div>
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-5 inline-flex w-fit items-center gap-2 rounded-lg bg-slate-950 px-3 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Open live website
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          )}
          {previewEmbedStatus.canEmbed && previewExamples.length > 0 ? (
            <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-lg border border-white/20 bg-[#273647]/95 p-3 shadow-lg shadow-slate-950/30">
              <div className="text-xs font-semibold uppercase tracking-wide text-cyan-200">
                Examples from this scan
              </div>
              <div className="mt-2 space-y-1.5">
                {previewExamples.slice(0, 3).map((example, index) => (
                  <div
                    key={`${example}-${index}`}
                    className="truncate text-xs leading-5 text-slate-100"
                  >
                    {example}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <p className="mt-3 text-xs leading-5 text-slate-400">
        {previewEmbedStatus.canEmbed
          ? "Some websites block embeds with security headers. The report findings still remain available below."
          : "The scan still works. Only the embedded live preview is blocked by the target website's browser security policy."}
      </p>
    </aside>
  );
}

function SaveReportPanel({
  scanId,
  savedReports,
}: {
  scanId: string;
  savedReports: SavedReport[];
}) {
  const latest = getSavedReportMeta(savedReports[0]?.content);
  const previous = getSavedReportMeta(savedReports[1]?.content);
  const improvement =
    latest && previous ? latest.overallScore - previous.overallScore : null;

  return (
    <div className="rounded-lg border border-[#F35A5D]/30 bg-[#F35A5D]/10 p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Save className="h-4 w-4" />
        Save & PDF
      </div>
      <p className="mt-2 text-sm leading-6 text-emerald-50/80">
        Save a dated report before updates, then scan again after the work to
        compare scores.
      </p>

      <div className="mt-4 grid gap-2">
        <form action={`/api/scans/${scanId}/reports`} method="post">
          <button
            type="submit"
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#F35A5D] px-3 text-sm font-semibold text-white transition hover:bg-[#c2393c]"
          >
            <Save className="h-4 w-4" />
            Save Report
          </button>
        </form>
        <a
          href={`/api/scans/${scanId}/reports/pdf`}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-slate-800/35 px-3 text-sm font-semibold text-white transition hover:bg-slate-700/50"
        >
          <Download className="h-4 w-4" />
          Download PDF
        </a>
      </div>

      {improvement !== null ? (
        <div className="mt-4 rounded-lg border border-white/10 bg-slate-800/35 p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-emerald-200">
            Latest change
          </div>
          <div className="mt-1 text-2xl font-semibold text-white">
            {improvement > 0 ? "+" : ""}
            {improvement}
          </div>
          <p className="text-xs leading-5 text-emerald-50/70">
            Compared with the previous saved report for this website.
          </p>
        </div>
      ) : null}

      <div className="mt-4 space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-emerald-200">
          Saved reports
        </div>
        {savedReports.length > 0 ? (
          savedReports.map((report) => {
            const meta = getSavedReportMeta(report.content);

            return (
              <div
                key={report.id}
                className="rounded-lg border border-white/10 bg-slate-800/35 p-1"
              >
                <div className="flex items-start justify-between gap-1">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {formatDate(report.createdAt)}
                    </div>
                    <div className="mt-1 break-words text-xs leading-5 text-emerald-50/70">
                      {meta?.website ?? report.scan.urls[0]?.url ?? "Saved website report"}
                    </div>
                  </div>
                  <div className="rounded-full border border-emerald-300/30 px-2.5 py-1 text-xs font-semibold text-emerald-100">
                    {meta ? `${meta.overallScore}/100` : "Saved"}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <p className="text-sm leading-6 text-emerald-50/70">
            No saved reports yet for this website.
          </p>
        )}
      </div>
    </div>
  );
}

function WebsiteMetricsPanel({ metrics }: { metrics: WebsiteMetric[] }) {
  if (metrics.length === 0) {
    return null;
  }

  return (
    <section className="rounded-lg border border-white/10 bg-[#273647] p-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Website Metrics
          </div>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Basic information found during the scan
          </h2>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className={`rounded-lg border p-3 ${
              metric.status
                ? platformStatusStyles[metric.status]
                : "border-white/10 bg-[#304051] text-slate-100"
            }`}
          >
            <div className="text-xs font-semibold uppercase tracking-wide opacity-70">
              {metric.label}
            </div>
            <div className="mt-2 break-words text-lg font-semibold text-white">
              {metric.value}
            </div>
            {metric.detail ? (
              <p className="mt-1 text-xs leading-5 opacity-75">{metric.detail}</p>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

function PlatformSnapshotCards({ snapshot }: { snapshot: PlatformSnapshot }) {
  if (snapshot.length === 0) {
    return null;
  }

  return (
    <section className="grid gap-3 md:grid-cols-3">
      {snapshot.map((card) => (
        <div
          key={card.title}
          className={`rounded-lg border p-4 ${platformStatusStyles[card.status]}`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide opacity-75">
                {card.title}
              </div>
              <h2 className="mt-2 text-lg font-semibold text-white">{card.label}</h2>
            </div>
            <span className="rounded-full border border-current/25 px-2.5 py-1 text-xs font-semibold uppercase">
              {card.status === "pass"
                ? "Pass"
                : card.status === "fail"
                  ? "Update"
                  : "Review"}
            </span>
          </div>
          <p className="mt-3 text-sm leading-6 opacity-85">{card.detail}</p>
        </div>
      ))}
    </section>
  );
}

function WebsiteUpdatesSection({
  findings,
  urlCount,
}: {
  findings: ReportFinding[];
  urlCount: number;
}) {
  const evidence = collectUpdateEvidence(findings);
  const score = getSectionScore(findings);
  const primaryAttention = getPrimaryAttention(findings);

  return (
    <section className="overflow-hidden rounded-lg border border-emerald-300/20 bg-[#273647]">
      <SectionTopBand attention={primaryAttention} />
      <div className="border-b border-white/10 bg-[#304051] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
              <MonitorCog className="h-4 w-4" />
              Needed Website Updates
            </div>
            <h2 className="mt-2 text-2xl font-semibold text-white">
              Maintenance and platform signals found on the site
            </h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
              This section turns visible site clues into a maintenance checklist.
              It is not saying every plugin or theme is broken. It shows what a
              developer should verify first in wp-admin, hosting, backups, and
              source control.
            </p>
          </div>
          <div className="grid gap-3 sm:min-w-[360px] sm:grid-cols-[120px_1fr]">
            <ScoreRing score={score} attention={primaryAttention} />
            <div className="grid grid-cols-2 gap-2 text-center">
              <MetricCard
                label="Needs Attention"
                value={attentionConfig[primaryAttention].label}
                tone={primaryAttention}
              />
              <MetricCard label="Signals" value={String(findings.length)} tone="CYAN" />
              <MetricCard label="URLs" value={String(urlCount)} tone="SLATE" />
              <MetricCard label="Perfect" value="100%" tone="EMERALD" />
            </div>
          </div>
        </div>
        <AttentionSummary findings={findings} />
      </div>

      <div className="flex flex-col gap-4 p-5">
        <div className="order-2 space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <UpdateSummaryCard
              icon={<ListChecks className="h-4 w-4" />}
              label="What to verify"
              items={[
                "WordPress core",
                "PHP version",
                "Active plugins",
                "Active theme",
                "Backups before updates",
              ]}
            />
            <UpdateSummaryCard
              icon={<SearchCode className="h-4 w-4" />}
              label="Visible evidence"
              items={[
                `${evidence.plugins.length} plugin clue${evidence.plugins.length === 1 ? "" : "s"}`,
                `${evidence.themes.length} theme clue${evidence.themes.length === 1 ? "" : "s"}`,
                evidence.server ? "Server header found" : "Server header hidden",
                evidence.generator ? "Generator tag found" : "Generator tag hidden",
              ]}
            />
            <UpdateSummaryCard
              icon={<ShieldAlert className="h-4 w-4" />}
              label="Cannot verify publicly"
              items={[
                "Actual PHP version",
                "Exact plugin versions",
                "Available updates",
                "Backup status",
              ]}
            />
          </div>

          <div className="rounded-lg border border-white/10 bg-[#304051] p-4">
            <h3 className="text-sm font-semibold text-white">Action Checklist</h3>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {[
                "Log into wp-admin and check core/plugin/theme update notices.",
                "Check hosting for PHP version, SSL, backups, and staging availability.",
                "Review visible plugins and remove anything unused or abandoned.",
                "Confirm theme updates will not overwrite custom work.",
                "Run updates in staging first when the site is business-critical.",
                "Retest ADA, speed, and SEO after maintenance updates.",
              ].map((item) => (
                <div
                  key={item}
                  className="flex gap-2 rounded-lg border border-white/10 bg-slate-800/35 p-3 text-sm leading-6 text-slate-300"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <AttentionFindingList
              findings={findings}
              renderFinding={(finding) => (
                <UpdateFindingCard key={finding.id} finding={finding} />
              )}
            />
          </div>
        </div>

        <div className="order-1 space-y-4">
          <EvidencePanel title="Examples From This Site">
            {evidence.examples.length > 0 ? (
              <div className="space-y-2">
                {evidence.examples.slice(0, 10).map((example, index) => (
                  <code
                    key={`${example}-${index}`}
                    className="block overflow-hidden text-ellipsis rounded-md border border-white/10 bg-slate-900/35 px-3 py-2 text-xs leading-5 text-cyan-100"
                  >
                    {example}
                  </code>
                ))}
              </div>
            ) : (
              <p className="text-sm leading-6 text-slate-400">
                No source path examples were stored for this scan.
              </p>
            )}
          </EvidencePanel>

          <EvidencePanel title="Detected Plugins">
            {evidence.plugins.length > 0 ? (
              <TagList items={evidence.plugins} />
            ) : (
              <p className="text-sm text-slate-400">No plugin slugs detected.</p>
            )}
          </EvidencePanel>

          <EvidencePanel title="Detected Theme / Server">
            <div className="space-y-3 text-sm leading-6 text-slate-300">
              <InfoRow label="Theme" value={evidence.themes.join(", ") || "Not detected"} />
              <InfoRow label="Server" value={evidence.server ?? "Hidden"} />
              <InfoRow label="Powered By" value={evidence.poweredBy ?? "Hidden"} />
              <InfoRow label="Generator" value={evidence.generator ?? "Hidden"} />
            </div>
          </EvidencePanel>

          <div className="rounded-lg border border-amber-300/20 bg-amber-300/10 p-4 text-sm leading-6 text-amber-100">
            <span className="font-semibold">Important: </span>
            public scans can detect clues, not the exact update state. To confirm
            “needs WordPress/PHP/plugin update,” connect the site, use wp-admin,
            or check hosting.
          </div>
        </div>
      </div>
    </section>
  );
}

function GenericFindingSection({
  category,
  findings,
  waveReportUrl,
  waveTargetUrl,
}: {
  category: (typeof categoryOrder)[number];
  findings: ReportFinding[];
  waveReportUrl?: string | null;
  waveTargetUrl?: string | null;
}) {
  const score = getSectionScore(findings);
  const primaryAttention = getPrimaryAttention(findings);

  return (
    <section className="overflow-hidden rounded-lg border border-white/10 bg-[#273647]">
      <SectionTopBand attention={primaryAttention} />
      <div className="border-b border-white/10 bg-[#304051] p-5">
        <div className="grid gap-4 lg:grid-cols-[1fr_120px] lg:items-center">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              {getCategoryContext(category)}
            </div>
            <h2 className="mt-2 text-2xl font-semibold text-white">
              {categoryLabels[category]}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              {getCategorySummary(category, findings)}
            </p>
          </div>
          <ScoreRing score={score} attention={primaryAttention} />
        </div>
        <AttentionSummary findings={findings} />
      </div>

      <div className="space-y-4 p-5">
        {category === "ADA" && waveReportUrl ? (
          <WaveReportPanel waveReportUrl={waveReportUrl} targetUrl={waveTargetUrl} />
        ) : null}

        <AttentionFindingList
          findings={findings}
          renderFinding={(finding) => (
            <article
              key={finding.id}
              className="rounded-lg border border-white/10 bg-[#304051] p-4"
            >
              <FindingHeader finding={finding} />
              <RecommendationBlocks finding={finding} />
              <EvidenceDetails finding={finding} />
            </article>
          )}
        />
      </div>
    </section>
  );
}

function WaveReportPanel({
  waveReportUrl,
  targetUrl,
}: {
  waveReportUrl: string;
  targetUrl?: string | null;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-cyan-300/20 bg-[#304051]">
      <div className="flex flex-col gap-3 border-b border-white/10 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-cyan-100">
            <ShieldAlert className="h-4 w-4 text-cyan-300" />
            WAVE visual ADA review
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
            Use this visual WAVE report to spot where accessibility fixes are showing
            up on the scanned page.
          </p>
          {targetUrl ? (
            <p className="mt-1 break-words text-xs leading-5 text-slate-500">
              {targetUrl}
            </p>
          ) : null}
        </div>
        <a
          href={waveReportUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/10 bg-slate-800/40 px-3 text-sm font-semibold text-slate-100 transition hover:bg-slate-700/60"
        >
          Open WAVE
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>
      <iframe
        title="WAVE accessibility report"
        src={waveReportUrl}
        className="h-[640px] w-full bg-white"
        loading="lazy"
        referrerPolicy="no-referrer"
        sandbox="allow-forms allow-popups allow-same-origin allow-scripts"
      />
    </div>
  );
}

function FindingHeader({ finding }: { finding: ReportFinding }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h3 className="font-semibold text-white">{finding.title}</h3>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          {getFindingDescription(finding)}
        </p>
      </div>
      <span
        className={`inline-flex w-fit shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${severityStyles[finding.severity]}`}
      >
        {finding.severity}
      </span>
    </div>
  );
}

function SectionTopBand({
  attention,
}: {
  attention: keyof typeof attentionConfig;
}) {
  return (
    <div
      className="h-1.5"
      style={{
        background: `linear-gradient(90deg, ${attentionConfig[attention].color}, rgba(255,255,255,0.08))`,
      }}
    />
  );
}

function ScoreRing({
  score,
  attention,
}: {
  score: number;
  attention: keyof typeof attentionConfig;
}) {
  const color = attentionConfig[attention].color;

  return (
    <div className="flex justify-center">
      <div
        className="grid h-28 w-28 place-items-center rounded-full p-1"
        style={{
          background: `conic-gradient(${color} ${score * 3.6}deg, rgba(255,255,255,0.12) 0deg)`,
        }}
        aria-label={`Section score ${score} percent`}
      >
        <div className="grid h-full w-full place-items-center rounded-full bg-[#273647] text-center">
          <div>
            <div className="text-3xl font-semibold text-white">{score}</div>
            <div className="text-xs font-medium text-slate-400">/ 100</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniScoreCircle({
  score,
  attention,
}: {
  score: number;
  attention: keyof typeof attentionConfig;
}) {
  const color = attentionConfig[attention].color;

  return (
    <div
      className="grid h-20 w-20 place-items-center rounded-full p-1"
      style={{
        background: `conic-gradient(${color} ${score * 3.6}deg, rgba(255,255,255,0.12) 0deg)`,
      }}
      aria-label={`Section score ${score} percent`}
    >
      <div className="grid h-full w-full place-items-center rounded-full bg-[#273647] text-center">
        <div>
          <div className="text-xl font-semibold text-white">{score}</div>
          <div className="text-[10px] font-medium text-slate-400">/ 100</div>
        </div>
      </div>
    </div>
  );
}

function AttentionSummary({ findings }: { findings: ReportFinding[] }) {
  const summary = getAttentionSummary(findings);

  return (
    <div className="mt-5 grid gap-2 sm:grid-cols-4">
      {attentionOrder.map((attention) => (
        <div
          key={attention}
          className={`rounded-lg border px-3 py-2 ${attentionConfig[attention].classes}`}
        >
          <div className="text-lg font-semibold">{summary[attention]}</div>
          <div className="text-xs font-medium opacity-80">
            {attentionConfig[attention].label}
          </div>
        </div>
      ))}
    </div>
  );
}

function AttentionFindingList({
  findings,
  renderFinding,
}: {
  findings: ReportFinding[];
  renderFinding: (finding: ReportFinding) => ReactNode;
}) {
  const grouped = attentionOrder
    .map((attention) => ({
      attention,
      findings: findings.filter((finding) => getAttentionLevel(finding) === attention),
    }))
    .filter((group) => group.findings.length > 0);

  return (
    <div className="space-y-5">
      {grouped.map((group) => (
        <section key={group.attention}>
          <div
            className={`mb-3 inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${attentionConfig[group.attention].classes}`}
          >
            {attentionConfig[group.attention].label} Attention
          </div>
          <div className="space-y-3">{group.findings.map(renderFinding)}</div>
        </section>
      ))}
    </div>
  );
}

function UpdateFindingCard({ finding }: { finding: ReportFinding }) {
  const examples = getStringArrayFromEvidence(finding.evidence, "examples");

  return (
    <article className="rounded-lg border border-white/10 bg-[#304051] p-4">
      <FindingHeader finding={finding} />
      <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_0.9fr]">
        <div className="space-y-3">
          <RecommendationBlocks finding={finding} />
          <EvidenceDetails finding={finding} />
        </div>
        <div className="rounded-lg border border-cyan-300/20 bg-cyan-300/10 p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-cyan-200">
            Site example
          </div>
          {examples.length > 0 ? (
            <code className="mt-2 block overflow-hidden text-ellipsis text-xs leading-5 text-cyan-50">
              {examples[0]}
            </code>
          ) : (
            <p className="mt-2 text-sm leading-6 text-cyan-100/80">
              No source example stored for this item.
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

function MetricCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: keyof typeof attentionConfig | "EMERALD" | "CYAN" | "SLATE";
}) {
  const tones = {
    URGENT: "border-red-300/20 bg-red-300/10 text-red-100",
    HIGH: "border-orange-300/20 bg-orange-300/10 text-orange-100",
    MEDIUM: "border-amber-300/20 bg-amber-300/10 text-amber-100",
    LOW: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100",
    EMERALD: "border-emerald-300/20 bg-emerald-300/10 text-emerald-100",
    CYAN: "border-cyan-300/20 bg-cyan-300/10 text-cyan-100",
    SLATE: "border-white/10 bg-[#304051] text-slate-100",
  };

  return (
    <div className={`rounded-lg border p-3 ${tones[tone]}`}>
      <div className="text-lg font-semibold">{value}</div>
      <div className="mt-1 text-xs text-current opacity-75">{label}</div>
    </div>
  );
}

function UpdateSummaryCard({
  icon,
  label,
  items,
}: {
  icon: ReactNode;
  label: string;
  items: string[];
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#304051] p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <span className="text-emerald-300">{icon}</span>
        {label}
      </div>
      <div className="mt-3 space-y-2">
        {items.map((item) => (
          <div key={item} className="flex gap-2 text-sm text-slate-300">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-300" />
            <span>{item}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function EvidencePanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#304051] p-4">
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function RecommendationBlocks({ finding }: { finding: ReportFinding }) {
  const impact = getFindingImpact(finding);

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-emerald-300/20 bg-emerald-300/10 p-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-emerald-200">
          Recommended fix
        </div>
        <p className="mt-2 text-sm leading-6 text-emerald-50">
          {getFindingRecommendation(finding)}
        </p>
      </div>
      {impact ? (
        <div className="rounded-lg border border-sky-300/20 bg-sky-300/10 p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-sky-200">
            Why it matters
          </div>
          <p className="mt-2 text-sm leading-6 text-sky-50">{impact}</p>
        </div>
      ) : null}
    </div>
  );
}

function EvidenceDetails({ finding }: { finding: ReportFinding }) {
  const counts = getEvidenceCounts(finding.evidence);
  const examples = getStringArrayFromEvidence(finding.evidence, "examples");
  const missingSecurityHeaders = getStringArrayFromEvidence(
    finding.evidence,
    "missingSecurityHeaders",
  );

  if (counts.length === 0 && examples.length === 0 && missingSecurityHeaders.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 rounded-lg border border-white/10 bg-slate-800/35 p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-300">
        Specific items found on this site
      </div>

      {counts.length > 0 ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {counts.slice(0, 6).map((count, index) => (
            <div
              key={`${count.label}-${count.value}-${index}`}
              className="rounded-lg border border-white/10 bg-[#304051] p-3"
            >
              <div className="text-lg font-semibold text-white">{count.value}</div>
              <div className="mt-1 text-xs leading-5 text-slate-400">{count.label}</div>
            </div>
          ))}
        </div>
      ) : null}

      {missingSecurityHeaders.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {missingSecurityHeaders.map((header, index) => (
            <span
              key={`${header}-${index}`}
              className="rounded-full border border-orange-300/20 bg-orange-300/10 px-2.5 py-1 text-xs font-medium text-orange-100"
            >
              {header}
            </span>
          ))}
        </div>
      ) : null}

      {examples.length > 0 ? (
        <div className="mt-3 space-y-2">
          {examples.slice(0, 6).map((example, index) => (
            <code
              key={`${example}-${index}`}
              className="block overflow-hidden text-ellipsis rounded-md border border-white/10 bg-[#1f2b38] px-3 py-2 text-xs leading-5 text-cyan-100"
            >
              {example}
            </code>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function TagList({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.slice(0, 24).map((item) => (
        <span
          key={item}
          className="rounded-full border border-white/10 bg-slate-800/35 px-2.5 py-1 text-xs font-medium text-slate-200"
        >
          {item}
        </span>
      ))}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 border-b border-white/10 pb-2 last:border-0 last:pb-0">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </span>
      <span className="break-words text-slate-200">{value}</span>
    </div>
  );
}

function collectUpdateEvidence(findings: ReportFinding[]) {
  const plugins = new Set<string>();
  const themes = new Set<string>();
  const examples = new Set<string>();
  let server: string | undefined;
  let poweredBy: string | undefined;
  let generator: string | undefined;

  findings.forEach((finding) => {
    getStringArrayFromEvidence(finding.evidence, "plugins").forEach((plugin) =>
      plugins.add(plugin),
    );
    getStringArrayFromEvidence(finding.evidence, "themes").forEach((theme) =>
      themes.add(theme),
    );
    getStringArrayFromEvidence(finding.evidence, "examples").forEach((example) =>
      examples.add(example),
    );
    server ??= getStringFromEvidence(finding.evidence, "server");
    poweredBy ??= getStringFromEvidence(finding.evidence, "poweredBy");
    generator ??= getStringFromEvidence(finding.evidence, "generator");
  });

  return {
    plugins: Array.from(plugins),
    themes: Array.from(themes),
    examples: Array.from(examples),
    server,
    poweredBy,
    generator,
  };
}

function sortFindingsByAttention(findings: ReportFinding[]) {
  return [...findings].sort((first, second) => {
    const attentionDifference =
      attentionOrder.indexOf(getAttentionLevel(first)) -
      attentionOrder.indexOf(getAttentionLevel(second));

    if (attentionDifference !== 0) {
      return attentionDifference;
    }

    return severityWeight(second.severity) - severityWeight(first.severity);
  });
}

function getAttentionLevel(finding: ReportFinding) {
  if (finding.severity === "CRITICAL") {
    return "URGENT";
  }

  if (finding.severity === "HIGH") {
    return "HIGH";
  }

  if (finding.severity === "MEDIUM") {
    return "MEDIUM";
  }

  return "LOW";
}

function getAttentionSummary(findings: ReportFinding[]) {
  return findings.reduce(
    (summary, finding) => {
      summary[getAttentionLevel(finding)] += 1;
      return summary;
    },
    {
      URGENT: 0,
      HIGH: 0,
      MEDIUM: 0,
      LOW: 0,
    } as Record<keyof typeof attentionConfig, number>,
  );
}

function getPrimaryAttention(findings: ReportFinding[]) {
  return (
    attentionOrder.find((attention) =>
      findings.some((finding) => getAttentionLevel(finding) === attention),
    ) ?? "LOW"
  );
}

function getPriorityFindings(findings: ReportFinding[]) {
  const sortedFindings = sortFindingsByAttention(findings);
  const actionableFindings = sortedFindings.filter(
    (finding) => finding.severity !== "INFO",
  );

  return (actionableFindings.length > 0 ? actionableFindings : sortedFindings).slice(
    0,
    3,
  );
}

function getUrgentUpdatePreview(findings: ReportFinding[]): UrgentUpdatePreview {
  const sortedFindings = sortFindingsByAttention(findings);
  const urgentFindings = sortedFindings.filter(
    (finding) => getAttentionLevel(finding) === "URGENT",
  );

  if (urgentFindings.length > 0) {
    return {
      attention: "URGENT",
      findings: urgentFindings,
    };
  }

  return {
    attention: "HIGH",
    findings: sortedFindings.filter((finding) => getAttentionLevel(finding) === "HIGH"),
  };
}

function getOverallScore(ratings: SectionRating[]) {
  const activeRatings = ratings.filter((rating) => rating.findingCount > 0);

  if (activeRatings.length === 0) {
    return 100;
  }

  return Math.round(
    activeRatings.reduce((total, rating) => total + rating.score, 0) /
      activeRatings.length,
  );
}

function getAttentionFromScore(score: number): keyof typeof attentionConfig {
  if (score < 50) {
    return "URGENT";
  }

  if (score < 70) {
    return "HIGH";
  }

  if (score < 90) {
    return "MEDIUM";
  }

  return "LOW";
}

function getPreviewExamples(findings: ReportFinding[]) {
  const evidenceExamples = findings.flatMap((finding) =>
    getStringArrayFromEvidence(finding.evidence, "examples").map((example) =>
      shortUrl(example),
    ),
  );
  const findingExamples = findings.map(
    (finding) => `${categoryLabels[finding.category]}: ${finding.title}`,
  );

  return Array.from(new Set([...evidenceExamples, ...findingExamples])).slice(0, 4);
}

function getWaveReportUrl(targetUrl: string) {
  if (!targetUrl) {
    return null;
  }

  return `https://wave.webaim.org/report#/${targetUrl}`;
}

async function getPreviewEmbedStatus(previewUrl: string): Promise<PreviewEmbedStatus> {
  if (!previewUrl) {
    return {
      canEmbed: false,
      reason: "No preview URL",
      detail: "No website URL was available for the live preview.",
    };
  }

  try {
    const parsedUrl = new URL(previewUrl);

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      return {
        canEmbed: false,
        reason: "Unsupported preview URL",
        detail: "Only HTTP and HTTPS websites can be shown in the preview area.",
      };
    }
  } catch {
    return {
      canEmbed: false,
      reason: "Invalid preview URL",
      detail: "The saved website URL could not be parsed for the preview area.",
    };
  }

  const headResponse = await fetchPreviewHeaders(previewUrl, "HEAD");
  const response =
    headResponse && headResponse.status !== 405
      ? headResponse
      : await fetchPreviewHeaders(previewUrl, "GET");

  if (!response) {
    return {
      canEmbed: false,
      reason: "Preview not verified",
      detail:
        "The report could not confirm this website allows embedded previews, so it is shown as an external link instead of a broken iframe.",
    };
  }

  return getEmbedStatusFromHeaders(response.headers);
}

async function fetchPreviewHeaders(
  previewUrl: string,
  method: "HEAD" | "GET",
): Promise<Response | null> {
  try {
    return await fetch(previewUrl, {
      method,
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
      headers: {
        "user-agent": "WebsiteScannerBot/0.1",
        ...(method === "GET" ? { range: "bytes=0-0" } : {}),
      },
    });
  } catch {
    return null;
  }
}

function getEmbedStatusFromHeaders(headers: Headers): PreviewEmbedStatus {
  const xFrameOptions = headers.get("x-frame-options")?.trim();

  if (xFrameOptions) {
    return {
      canEmbed: false,
      reason: "X-Frame-Options",
      detail:
        "The target website sends an X-Frame-Options header. Browsers enforce this header and will not display the site inside another website.",
      header: `X-Frame-Options: ${xFrameOptions}`,
    };
  }

  const contentSecurityPolicy = headers.get("content-security-policy");
  const frameAncestors = contentSecurityPolicy
    ? getCspDirective(contentSecurityPolicy, "frame-ancestors")
    : null;

  if (frameAncestors && !allowsBroadFrameAncestors(frameAncestors)) {
    return {
      canEmbed: false,
      reason: "CSP frame-ancestors",
      detail:
        "The target website sends a Content-Security-Policy frame-ancestors rule. Browsers use that rule to stop other sites from embedding it.",
      header: `Content-Security-Policy: frame-ancestors ${frameAncestors}`,
    };
  }

  return {
    canEmbed: true,
    reason: "Embeddable",
    detail:
      "No blocking X-Frame-Options or Content-Security-Policy frame-ancestors header was detected.",
  };
}

function getCspDirective(policy: string, directiveName: string) {
  const directive = policy
    .split(";")
    .map((part) => part.trim())
    .find((part) =>
      part.toLowerCase().startsWith(`${directiveName.toLowerCase()} `),
    );

  return directive?.slice(directiveName.length).trim() ?? null;
}

function allowsBroadFrameAncestors(frameAncestors: string) {
  const normalized = frameAncestors.toLowerCase();

  return normalized.includes("*");
}

function getClientUpdateDrivers(findings: ReportFinding[]): ClientUpdateDriver[] {
  const highPriorityCount = findings.filter((finding) =>
    ["CRITICAL", "HIGH"].includes(finding.severity),
  ).length;
  const publicAccessibilityContext = getPublicAccessibilityContext(findings);
  const actionableAdaIssueCount = findings.filter(
    (finding) =>
      finding.category === "ADA" &&
      finding.severity !== "INFO" &&
      finding.title !== "Public-sector or school accessibility context detected",
  ).length;
  const updateCount = countFindingsInCategory(findings, "WEBSITE_UPDATES");
  const functionalityCount = countFindingsInCategory(findings, "FUNCTIONALITY");
  const aiCount = countFindingsInCategory(findings, "AI_OPPORTUNITIES");
  const trackingCount = countMatchingFindings(
    findings,
    /conversion|tracking|analytics|lead actions/i,
  );
  const credibilityCount = countMatchingFindings(
    findings,
    /trust signals|localbusiness|stale|placeholder|sensitive public files|dkim|bimi/i,
  );
  const trustCount =
    countFindingsInCategory(findings, "ADA") +
    countFindingsInCategory(findings, "SEO") +
    countFindingsInCategory(findings, "SPEED") +
    countFindingsInCategory(findings, "SECURITY");
  const drivers: ClientUpdateDriver[] = [];

  if (publicAccessibilityContext && actionableAdaIssueCount > 0) {
    drivers.push({
      label: "ADA risk",
      title: "Lead with accessibility for this site",
      detail: `${publicAccessibilityContext.label} signals were detected and ${actionableAdaIssueCount} ADA issue${actionableAdaIssueCount === 1 ? "" : "s"} need attention. This is a stronger approval reason for government or school-related work.`,
      classes: "border-red-300/25 bg-red-300/10 text-red-100",
    });
  }

  if (highPriorityCount > 0) {
    drivers.push({
      label: "Risk",
      title: "Fix the highest-risk items first",
      detail: `${highPriorityCount} high-priority item${highPriorityCount === 1 ? "" : "s"} can be used to explain why waiting may cost more later.`,
      classes: "border-red-300/25 bg-red-300/10 text-red-100",
    });
  }

  if (functionalityCount > 0) {
    drivers.push({
      label: "Leads",
      title: "Reduce lost calls, forms, and bookings",
      detail: "Functionality findings make the update easier to justify because they connect directly to customer actions.",
      classes: "border-cyan-300/25 bg-cyan-300/10 text-cyan-100",
    });
  }

  if (trackingCount > 0) {
    drivers.push({
      label: "Tracking",
      title: "Show what leads are worth fixing",
      detail: "Tracking findings connect the website update to measurable calls, forms, bookings, and ad conversions.",
      classes: "border-sky-300/25 bg-sky-300/10 text-sky-100",
    });
  }

  if (aiCount > 0) {
    drivers.push({
      label: "Time",
      title: "Use AI to save staff follow-up time",
      detail: "AI opportunities turn the update into an automation project, not only a maintenance expense.",
      classes: "border-violet-300/25 bg-violet-300/10 text-violet-100",
    });
  }

  if (credibilityCount > 0 || trustCount > 0) {
    drivers.push({
      label: "Trust",
      title: "Improve credibility before visitors contact",
      detail: "Trust, content freshness, local SEO, security, and ADA findings give clients clearer reasons to modernize.",
      classes: "border-emerald-300/25 bg-emerald-300/10 text-emerald-100",
    });
  }

  if (updateCount > 0 || drivers.length === 0) {
    drivers.push({
      label: "Maintenance",
      title: "Show a clear update path",
      detail: "The report gives the client a practical checklist instead of a vague recommendation to modernize.",
      classes: "border-amber-300/25 bg-amber-300/10 text-amber-100",
    });
  }

  return drivers.slice(0, 4);
}

function getUpdateJustification(findings: ReportFinding[]): UpdateJustification {
  const factors = [
    buildJustificationFactor({
      label: "Lost leads",
      detail:
        "Forms, phone links, booking paths, CTAs, and tracking gaps make missed inquiries easier to explain.",
      classes: "border-cyan-300/25 bg-cyan-300/10 text-cyan-100",
      findings: findings.filter(
        (finding) =>
          finding.category === "FUNCTIONALITY" &&
          /form|phone|email|booking|lead|cta|action|conversion|tracking|analytics|broken/i.test(
            `${finding.title} ${finding.description}`,
          ),
      ),
    }),
    buildJustificationFactor({
      label: "Marketing waste",
      detail:
        "SEO, indexing, schema, sitemap, robots, and analytics findings help connect updates to traffic quality.",
      classes: "border-sky-300/25 bg-sky-300/10 text-sky-100",
      findings: findings.filter((finding) =>
        ["SEO", "SPEED", "FUNCTIONALITY"].includes(finding.category) &&
        /seo|title|description|heading|canonical|schema|localbusiness|robots|sitemap|noindex|conversion|tracking|analytics|speed|lighthouse|performance/i.test(
          `${finding.title} ${finding.description}`,
        ),
      ),
    }),
    buildJustificationFactor({
      label: "Compliance",
      detail:
        "ADA findings matter more when the scan also sees school, government, or public-service context.",
      classes: "border-red-300/25 bg-red-300/10 text-red-100",
      findings: findings.filter(
        (finding) =>
          finding.category === "ADA" &&
          (finding.severity !== "INFO" ||
            /public-sector|school|government|accessibility context/i.test(
              finding.title,
            )),
      ),
    }),
    buildJustificationFactor({
      label: "Trust risk",
      detail:
        "Security, trust-signal, stale-content, email-authentication, and reputation issues reduce confidence.",
      classes: "border-emerald-300/25 bg-emerald-300/10 text-emerald-100",
      findings: findings.filter(
        (finding) =>
          ["SECURITY", "SEO"].includes(finding.category) &&
          /security|sensitive|trust|stale|placeholder|localbusiness|dkim|bimi|spf|dmarc|reputation|blocklist|mixed content/i.test(
            `${finding.title} ${finding.description}`,
          ),
      ),
    }),
    buildJustificationFactor({
      label: "Maintenance",
      detail:
        "CMS, plugin, theme, PHP, legacy library, and update findings show what should be verified in the refresh.",
      classes: "border-amber-300/25 bg-amber-300/10 text-amber-100",
      findings: findings.filter(
        (finding) =>
          finding.category === "WEBSITE_UPDATES" ||
          /legacy frontend|wordpress|plugin|theme|php|update|maintenance/i.test(
            `${finding.title} ${finding.description}`,
          ),
      ),
    }),
    buildJustificationFactor({
      label: "Staff time",
      detail:
        "AI assistant, intake, FAQ, booking, and support findings turn the update into a time-saving project.",
      classes: "border-violet-300/25 bg-violet-300/10 text-violet-100",
      findings: findings.filter((finding) => finding.category === "AI_OPPORTUNITIES"),
    }),
  ];
  const activeFactorCount = factors.filter((factor) => factor.value > 0).length;
  const averageFactorScore =
    factors.reduce((total, factor) => total + factor.value, 0) / factors.length;
  const score = Math.min(
    100,
    Math.round(averageFactorScore + activeFactorCount * 4),
  );

  return {
    score,
    label:
      score >= 75
        ? "Strong case"
        : score >= 45
          ? "Moderate case"
          : score > 0
            ? "Light case"
            : "Baseline",
    detail:
      score > 0
        ? `${activeFactorCount} of ${factors.length} client-facing update reasons have evidence in this scan. Use these to explain why the website update matters now.`
        : "No major sales-case signals were detected yet. Use the detailed findings below for a baseline review.",
    factors,
  };
}

function buildJustificationFactor({
  label,
  detail,
  classes,
  findings,
}: {
  label: string;
  detail: string;
  classes: string;
  findings: ReportFinding[];
}): JustificationFactor {
  const value =
    findings.length === 0
      ? 0
      : Math.min(
          100,
          findings.reduce(
            (total, finding) => total + Math.max(8, severityWeight(finding.severity)),
            0,
          ),
        );

  return {
    label,
    value,
    detail:
      value > 0
        ? `${findings.length} related signal${findings.length === 1 ? "" : "s"} found. ${detail}`
        : `No strong signal found yet. ${detail}`,
    classes: value > 0 ? classes : "border-white/10 bg-[#304051] text-slate-300",
  };
}

function countFindingsInCategory(
  findings: ReportFinding[],
  category: keyof typeof categoryLabels,
) {
  return findings.filter((finding) => finding.category === category).length;
}

function countMatchingFindings(findings: ReportFinding[], pattern: RegExp) {
  return findings.filter((finding) =>
    pattern.test(`${finding.title} ${finding.description}`),
  ).length;
}

function getPublicAccessibilityContext(findings: ReportFinding[]) {
  const contextFinding = findings.find((finding) => {
    if (!isRecord(finding.evidence)) {
      return false;
    }

    return isRecord(finding.evidence.publicServiceContext);
  });

  if (!contextFinding || !isRecord(contextFinding.evidence)) {
    return null;
  }

  const context = contextFinding.evidence.publicServiceContext;

  if (!isRecord(context)) {
    return null;
  }

  const label = context.label;
  const level = context.level;

  if (typeof label !== "string" || typeof level !== "string") {
    return null;
  }

  return { label, level };
}

function getSectionScore(findings: ReportFinding[]) {
  const penalty = findings.reduce((total, finding) => {
    return total + severityWeight(finding.severity);
  }, 0);

  return Math.max(0, Math.min(100, 100 - penalty));
}

function severityWeight(severity: ReportFinding["severity"]) {
  const weights = {
    CRITICAL: 35,
    HIGH: 25,
    MEDIUM: 14,
    LOW: 7,
    INFO: 0,
  };

  return weights[severity];
}

function getCategoryContext(category: keyof typeof categoryLabels) {
  const contexts = {
    WEBSITE_UPDATES: "Maintenance",
    FUNCTIONALITY: "Forms, email, and client actions",
    AI_OPPORTUNITIES: "Automation and staff time",
    ADA: "Accessibility",
    SPEED: "Performance",
    SEO: "Search visibility",
    SECURITY: "Hardening",
    TECHNICAL: "Diagnostics",
    OTHER: "Additional signals",
  };

  return contexts[category];
}

function getCategorySummary(
  category: keyof typeof categoryLabels,
  findings: ReportFinding[],
) {
  const topAttention = attentionConfig[getPrimaryAttention(findings)].label;
  const count = findings.length;
  const plural = count === 1 ? "finding" : "findings";
  const publicAccessibilityContext =
    category === "ADA" ? getPublicAccessibilityContext(findings) : null;
  const actionableAdaIssueCount = findings.filter(
    (finding) =>
      finding.category === "ADA" &&
      finding.severity !== "INFO" &&
      finding.title !== "Public-sector or school accessibility context detected",
  ).length;
  const summaries = {
    WEBSITE_UPDATES:
      "Maintenance clues from public source, headers, and CMS asset paths.",
    FUNCTIONALITY:
      "Public checks for contact forms, email DNS readiness, mail links, broken CTAs, and common client-action issues.",
    AI_OPPORTUNITIES:
      "Chatbot, AI assistant, lead intake, booking, FAQ, and support automation opportunities that can save client time.",
    ADA: "Accessibility issues and baseline checks that can affect visitors using assistive technology.",
    SPEED:
      "Performance signals from visible page weight, scripts, styles, and image usage.",
    SEO: "Search visibility checks for titles, descriptions, headings, canonicals, robots, and sitemap signals.",
    SECURITY:
      "Security and trust checks from headers, HTTPS behavior, and mixed-content clues.",
    TECHNICAL:
      "Connection, response, redirect, and diagnostic details for developers.",
    OTHER: "Additional scanner findings that do not fit the main report groups.",
  };

  if (publicAccessibilityContext && actionableAdaIssueCount > 0) {
    return `${summaries[category]} ${publicAccessibilityContext.label} signals were detected, so these ADA issues should be positioned as priority compliance and access fixes. ${count} ${plural}; highest attention level: ${topAttention}.`;
  }

  return `${summaries[category]} ${count} ${plural}; highest attention level: ${topAttention}.`;
}

function getFindingDescription(finding: ReportFinding) {
  const failure = getStoredScanFailure(finding);

  if (failure) {
    return failure.message;
  }

  return finding.title === "Scan failed"
    ? sanitizeScanFailureText(finding.description)
    : finding.description;
}

function getFindingImpact(finding: ReportFinding) {
  return getStoredScanFailure(finding)?.impact ?? finding.impact;
}

function getFindingRecommendation(finding: ReportFinding) {
  return (
    getStoredScanFailure(finding)?.recommendation ??
    finding.recommendation ??
    "Review this item during the maintenance check."
  );
}

function getStoredScanFailure(finding: ReportFinding) {
  if (finding.title !== "Scan failed" || !hasInternalErrorSignature(finding.description)) {
    return null;
  }

  return getScanFailurePresentation(new Error(finding.description));
}

function hasInternalErrorSignature(message: string) {
  return /__TURBOPACK__|Prisma|createMany|invocation|Expected FindingCategory|invalid input value|\.next\/dev/i.test(
    message,
  );
}

function getStringArrayFromEvidence(evidence: unknown, key: string) {
  if (!isRecord(evidence) || !Array.isArray(evidence[key])) {
    return [];
  }

  return evidence[key].filter((item): item is string => typeof item === "string");
}

function getStringFromEvidence(evidence: unknown, key: string) {
  if (!isRecord(evidence)) {
    return undefined;
  }

  return typeof evidence[key] === "string" ? evidence[key] : undefined;
}

function getEvidenceCounts(evidence: unknown) {
  if (!isRecord(evidence) || !Array.isArray(evidence.counts)) {
    return [];
  }

  return evidence.counts
    .map((item) => {
      if (!isRecord(item)) {
        return null;
      }

      const label = item.label;
      const value = item.value;

      if (typeof label !== "string" || typeof value !== "number") {
        return null;
      }

      return { label, value };
    })
    .filter((item): item is { label: string; value: number } => Boolean(item));
}

function getSavedReportMeta(content: unknown) {
  if (!isRecord(content)) {
    return null;
  }

  const overallScore = content.overallScore;
  const website = content.website;

  if (typeof overallScore !== "number") {
    return null;
  }

  return {
    overallScore,
    website: typeof website === "string" ? website : undefined,
  };
}

function getPlatformSnapshot(findings: ReportFinding[]): PlatformSnapshot {
  const snapshotFinding = findings.find((finding) => {
    if (!isRecord(finding.evidence)) {
      return false;
    }

    return isRecord(finding.evidence.platformSummary);
  });

  if (!snapshotFinding || !isRecord(snapshotFinding.evidence)) {
    return [];
  }

  const platformSummary = snapshotFinding.evidence.platformSummary;

  if (!isRecord(platformSummary)) {
    return [];
  }

  return [
    getPlatformCard(
      "PHP Version",
      platformSummary.php,
      "PHP hidden",
      "Confirm PHP version in hosting.",
    ),
    getPlatformCard(
      "WordPress Version",
      platformSummary.wordpress,
      "WP version hidden",
      "Confirm WordPress version in wp-admin.",
    ),
    getPlatformCard(
      "Plugin Updates",
      platformSummary.plugins,
      "Plugin versions hidden",
      "Confirm active plugin update notices in wp-admin.",
    ),
  ].filter((card): card is PlatformCard => Boolean(card));
}

function getWebsiteMetrics(findings: ReportFinding[]): WebsiteMetric[] {
  const metrics: WebsiteMetric[] = [];
  const responseFinding = findings.find(
    (finding) => finding.source === "technical-baseline" && finding.title === "Page response captured",
  );
  const responseEvidence = isRecord(responseFinding?.evidence)
    ? responseFinding.evidence
    : undefined;
  const status = getNumberFromEvidence(responseEvidence, "status");
  const finalUrl = getStringFromEvidence(responseEvidence, "finalUrl");
  const htmlSizeKb = getNumberFromEvidence(responseEvidence, "htmlSizeKb");
  const responseTimeMs = getNumberFromEvidence(responseEvidence, "responseTimeMs");
  const speedFinding = findings.find(
    (finding) => finding.source === "technical-baseline" && finding.category === "SPEED",
  );
  const speedEvidence = isRecord(speedFinding?.evidence) ? speedFinding.evidence : undefined;
  const imageCount = getNumberFromEvidence(speedEvidence, "imageCount");
  const scriptCount = getNumberFromEvidence(speedEvidence, "scriptCount");
  const stylesheetCount = getNumberFromEvidence(speedEvidence, "stylesheetCount");
  const performanceScore = getLighthouseScore(findings, "Lighthouse Performance score");
  const seoScore = getLighthouseScore(findings, "Lighthouse SEO score");
  const accessibilityScore = getLighthouseScore(findings, "Lighthouse Accessibility score");
  const bestPracticesScore = getLighthouseScore(findings, "Lighthouse Best Practices score");
  const fcp = getLighthouseDisplayValue(findings, "first-contentful-paint");
  const lcp = getLighthouseDisplayValue(findings, "largest-contentful-paint");
  const pageTitle = getStringFromEvidence(
    findings.find((finding) => finding.title === "Page title length should be reviewed")
      ?.evidence,
    "title",
  );
  const sitemapFinding = findings.find((finding) => finding.title === "Sitemap not found");
  const robotsFinding = findings.find((finding) => finding.title === "robots.txt not found");
  const noindexFinding = findings.find((finding) => finding.title === "Page has noindex directive");

  if (status !== undefined) {
    metrics.push({
      label: "HTTP Status",
      value: String(status),
      detail: finalUrl ? shortUrl(finalUrl) : undefined,
      status: status >= 200 && status < 400 ? "pass" : "fail",
    });
  }

  if (responseTimeMs !== undefined) {
    metrics.push({
      label: "HTML Response",
      value: formatMilliseconds(responseTimeMs),
      detail: "Time to fetch the page HTML",
      status: responseTimeMs < 1000 ? "pass" : responseTimeMs < 2500 ? "warn" : "fail",
    });
  }

  if (performanceScore !== undefined || fcp || lcp) {
    metrics.push({
      label: "Page Load Speed",
      value:
        performanceScore !== undefined
          ? `${performanceScore}/100`
          : fcp ?? lcp ?? "Measured",
      detail: [fcp ? `FCP ${fcp}` : "", lcp ? `LCP ${lcp}` : ""]
        .filter(Boolean)
        .join(" • "),
      status:
        performanceScore === undefined
          ? undefined
          : performanceScore >= 90
            ? "pass"
            : performanceScore >= 50
              ? "warn"
              : "fail",
    });
  }

  metrics.push({
    label: "Crawlable",
    value: noindexFinding || (status !== undefined && status >= 400) ? "Needs Review" : "Likely Yes",
    detail: noindexFinding
      ? "Noindex directive found"
      : status !== undefined && status >= 400
        ? `HTTP ${status} may block crawlers`
        : "No public noindex issue found",
    status: noindexFinding || (status !== undefined && status >= 400) ? "fail" : "pass",
  });

  metrics.push({
    label: "Robots / Sitemap",
    value: sitemapFinding || robotsFinding ? "Review" : "Found",
    detail: [
      robotsFinding ? "robots.txt missing" : "robots.txt ok",
      sitemapFinding ? "sitemap missing" : "sitemap ok",
    ].join(" • "),
    status: sitemapFinding ? "warn" : robotsFinding ? "warn" : "pass",
  });

  if (seoScore !== undefined || accessibilityScore !== undefined || bestPracticesScore !== undefined) {
    metrics.push({
      label: "Lighthouse Scores",
      value: [
        seoScore !== undefined ? `SEO ${seoScore}` : "",
        accessibilityScore !== undefined ? `ADA ${accessibilityScore}` : "",
        bestPracticesScore !== undefined ? `BP ${bestPracticesScore}` : "",
      ]
        .filter(Boolean)
        .join(" / "),
      detail: "SEO, accessibility, and best practices",
    });
  }

  if (htmlSizeKb !== undefined) {
    metrics.push({
      label: "Page Size",
      value: `${htmlSizeKb} KB`,
      detail: "HTML size only",
      status: htmlSizeKb < 250 ? "pass" : htmlSizeKb < 500 ? "warn" : "fail",
    });
  }

  if (
    imageCount !== undefined ||
    scriptCount !== undefined ||
    stylesheetCount !== undefined
  ) {
    metrics.push({
      label: "Assets",
      value: `${imageCount ?? 0} img / ${scriptCount ?? 0} JS / ${stylesheetCount ?? 0} CSS`,
      detail: "Visible source count",
    });
  }

  if (pageTitle) {
    metrics.push({
      label: "Page Title",
      value: pageTitle,
    });
  }

  return metrics.slice(0, 10);
}

function getLighthouseScore(findings: ReportFinding[], title: string) {
  const evidence = findings.find((finding) => finding.title === title)?.evidence;

  return getNumberFromEvidence(evidence, "score");
}

function getLighthouseDisplayValue(findings: ReportFinding[], auditId: string) {
  const evidence = findings.find((finding) => {
    if (!isRecord(finding.evidence)) {
      return false;
    }

    return finding.evidence.auditId === auditId;
  })?.evidence;

  return getStringFromEvidence(evidence, "displayValue");
}

function getPlatformCard(
  title: string,
  value: unknown,
  fallbackLabel: string,
  fallbackDetail: string,
): PlatformCard | null {
  if (!isRecord(value)) {
    return null;
  }

  const status = value.status;
  const label = value.label;
  const detail = value.detail;
  const version = value.version;
  const latestVersion = value.latestVersion;
  const checkedCount = value.checkedCount;
  const outdatedCount = value.outdatedCount;
  const hasConcreteVersion =
    typeof version === "string" || typeof latestVersion === "string";
  const hasPluginCheck =
    typeof checkedCount === "number" && checkedCount > 0;
  const hasOutdatedPlugins =
    typeof outdatedCount === "number" && outdatedCount > 0;

  if (!hasConcreteVersion && !hasPluginCheck && !hasOutdatedPlugins) {
    return null;
  }

  return {
    title,
    status:
      status === "pass" || status === "warn" || status === "fail"
        ? status
        : "warn",
    label: typeof label === "string" ? label : fallbackLabel,
    detail: typeof detail === "string" ? detail : fallbackDetail,
  };
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function getNumberFromEvidence(evidence: unknown, key: string) {
  if (!isRecord(evidence)) {
    return undefined;
  }

  return typeof evidence[key] === "number" ? evidence[key] : undefined;
}

function formatMilliseconds(milliseconds: number) {
  return milliseconds >= 1000
    ? `${(milliseconds / 1000).toFixed(1)}s`
    : `${Math.round(milliseconds)}ms`;
}

function shortUrl(value: string) {
  return value.length > 58 ? `${value.slice(0, 55)}...` : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The written review is drafted after the checks finish; for a few minutes a
// missing review means "still writing" rather than "failed".
function finishedRecently(date: Date) {
  return Date.now() - date.getTime() < 5 * 60 * 1000;
}
