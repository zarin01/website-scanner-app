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
