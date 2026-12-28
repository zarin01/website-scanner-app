type FindingLike = { title: string; source: string; evidence: unknown };

export function getScreenshotUrls(findings: FindingLike[]) {
  const browser = findings.find((finding) => finding.title === "Browser review snapshot");
  const evidence = isRecord(browser?.evidence) ? browser.evidence : null;
  const keys = isRecord(evidence?.screenshots) ? evidence.screenshots : {};
  const toUrl = (key: unknown) => (typeof key === "string" ? `/api/screenshots/${key}` : undefined);

  return { desktop: toUrl(keys.desktop), mobile: toUrl(keys.mobile) };
}

export function getToolLinks(findings: FindingLike[], website: string) {
  const gtmetrix = findings.find((finding) => finding.source === "gtmetrix" && isRecord(finding.evidence) && finding.evidence.reportUrl);
  const gtmetrixUrl = isRecord(gtmetrix?.evidence) ? String(gtmetrix.evidence.reportUrl) : "https://gtmetrix.com/";
  const encoded = encodeURIComponent(website);

  return [
    {
      label: "GTmetrix",
      detail: gtmetrix ? "Open this scan's GTmetrix report" : "Run a speed test (no API key set yet)",
      href: gtmetrixUrl,
    },
    { label: "WAVE", detail: "ADA/WCAG report for this page", href: `https://wave.webaim.org/report#/${encoded}` },
    { label: "Search Atlas", detail: "Run a site audit in Search Atlas", href: "https://dashboard.searchatlas.com/" },
    {
      label: "PageSpeed Insights",
      detail: "Google's speed report for this page",
      href: `https://pagespeed.web.dev/analysis?url=${encoded}`,
    },
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export type ToolResult = {
  tool: "GTmetrix" | "WAVE" | "Search Atlas";
  area: string;
  connected: boolean;
  headline?: { value: string; label: string; tone: "good" | "warn" | "bad" };
  stats: { label: string; value: string }[];
  items: string[];
  href: string;
  linkLabel: string;
  setupNote?: string;
};

// Results that came from Sean's three tools. Nothing here is estimated: a tool
// without an API connection shows a link to run it by hand instead of numbers.
export function getToolResults(findings: FindingLike[], website: string): ToolResult[] {
  const encoded = encodeURIComponent(website);

  return [getGtmetrixResult(findings), getWaveResult(findings, encoded), getSearchAtlasResult()];
}

function getGtmetrixResult(findings: FindingLike[]): ToolResult {
  const finding = findings.find((item) => item.source === "gtmetrix" && /^GTmetrix grade/.test(item.title));
  const evidence = isRecord(finding?.evidence) ? finding.evidence : null;

  if (!finding || !evidence) {
    const failed = findings.find((item) => item.source === "gtmetrix" && /did not complete/.test(item.title));

    return {
      tool: "GTmetrix",
      area: "Site speed",
      connected: false,
      stats: [],
      items: failed ? ["The GTmetrix test did not finish for this scan."] : [],
      href: "https://gtmetrix.com/",
      linkLabel: "Run on gtmetrix.com",
      setupNote: failed ? undefined : "Add GTMETRIX_API_KEY to show GTmetrix results here.",
    };
  }

  const num = (key: string) => (typeof evidence[key] === "number" ? (evidence[key] as number) : undefined);
  const grade = String(evidence.grade ?? "?");
  const seconds = (key: string) => (num(key) !== undefined ? `${(num(key)! / 1000).toFixed(1)}s` : "–");

  return {
    tool: "GTmetrix",
    area: "Site speed",
    connected: true,
    headline: { value: grade, label: "GTmetrix grade", tone: ["A", "B"].includes(grade) ? "good" : grade === "C" ? "warn" : "bad" },
    stats: [
      { label: "Performance", value: num("performance_score") !== undefined ? `${num("performance_score")}%` : "–" },
      { label: "Structure", value: num("structure_score") !== undefined ? `${num("structure_score")}%` : "–" },
      { label: "Largest Contentful Paint", value: seconds("largest_contentful_paint") },
      { label: "Total Blocking Time", value: num("total_blocking_time") !== undefined ? `${num("total_blocking_time")}ms` : "–" },
      { label: "Cumulative Layout Shift", value: num("cumulative_layout_shift") !== undefined ? num("cumulative_layout_shift")!.toFixed(2) : "–" },
      { label: "Fully loaded", value: seconds("fully_loaded_time") },
      { label: "Page size", value: num("page_bytes") !== undefined ? `${(num("page_bytes")! / 1_000_000).toFixed(1)} MB` : "–" },
      { label: "Requests", value: num("page_requests") !== undefined ? String(num("page_requests")) : "–" },
    ],
    items: findings.filter((item) => item.source === "gtmetrix" && item !== finding).map((item) => item.title),
    href: typeof evidence.reportUrl === "string" ? evidence.reportUrl : "https://gtmetrix.com/",
    linkLabel: "Open full GTmetrix report",
  };
}

function getWaveResult(findings: FindingLike[], encoded: string): ToolResult {
  const href = `https://wave.webaim.org/report#/${encoded}`;
  const summaryFinding = findings.find((item) => item.source === "wave-api" && item.title === "WAVE summary");
  const evidence = isRecord(summaryFinding?.evidence) ? summaryFinding.evidence : null;
  const summary = isRecord(evidence?.summary) ? evidence.summary : null;

  if (!summary) {
    return {
      tool: "WAVE",
      area: "ADA / WCAG",
      connected: false,
      stats: [],
      items: [],
      href,
      linkLabel: "Open WAVE report",
      setupNote: "Add WAVE_API_KEY to show WAVE results here.",
    };
  }

  const count = (key: string) => Number(summary[key] ?? 0);
  const problems = count("error") + count("contrast");
  const items = findings
    .filter((item) => item.source === "wave-api" && isRecord(item.evidence) && item.evidence.waveItem)
    .filter((item) => isRecord(item.evidence) && ["error", "contrast"].includes(String(item.evidence.waveCategory)))
    .slice(0, 6)
    .map((item) => {
      const itemEvidence = item.evidence as Record<string, unknown>;
      return `${item.title.replace(/^WAVE: /, "")} (${itemEvidence.count ?? 0})`;
    });

  return {
    tool: "WAVE",
    area: "ADA / WCAG",
    connected: true,
    headline: { value: String(problems), label: "Errors + contrast errors", tone: problems === 0 ? "good" : problems < 10 ? "warn" : "bad" },
    stats: [
      { label: "Errors", value: String(count("error")) },
      { label: "Contrast errors", value: String(count("contrast")) },
      { label: "Alerts", value: String(count("alert")) },
      { label: "Features", value: String(count("feature")) },
      { label: "Structural elements", value: String(count("structure")) },
      { label: "ARIA", value: String(count("aria")) },
    ],
    items,
    href,
    linkLabel: "Open full WAVE report",
  };
}

function getSearchAtlasResult(): ToolResult {
  return {
    tool: "Search Atlas",
    area: "SEO",
    connected: false,
    stats: [],
    items: [],
    href: "https://dashboard.searchatlas.com/",
    linkLabel: "Open Search Atlas",
    setupNote: "Needs a Search Atlas API key to show results here. Until then, run the site audit in Search Atlas.",
  };
}
