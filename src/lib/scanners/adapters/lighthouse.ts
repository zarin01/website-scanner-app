import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { launch } from "chrome-launcher";
import lighthouse from "lighthouse";
import type { ScannerAdapter, ScannerFinding } from "@/lib/scanners/types";

type LighthouseAudit = {
  id?: string;
  title?: string;
  description?: string;
  score?: number | null;
  scoreDisplayMode?: string;
  displayValue?: string;
  details?: unknown;
};

const categoryMap = {
  performance: "SPEED",
  accessibility: "ADA",
  "best-practices": "SECURITY",
  seo: "SEO",
} as const;

export const lighthouseScanner: ScannerAdapter = {
  name: "lighthouse",
  async run({ url }) {
    let lhr: LighthouseReport;

    try {
      lhr = await getLighthouseReport(url);
    } catch (error) {
      if (error instanceof PageSpeedQuotaError) {
        return [
          {
            category: "SPEED",
            severity: "INFO",
            title: "Lighthouse needs a PageSpeed API key",
            description:
              "On this server Lighthouse runs through Google's PageSpeed Insights API, which refused the request without an API key.",
            impact: "Speed, accessibility, SEO, and best-practice scores from Lighthouse are missing from this report.",
            recommendation:
              "Add PAGESPEED_API_KEY (a free Google Cloud API key with the PageSpeed Insights API turned on) to the server's environment.",
            evidence: { provider: "PageSpeed Insights", manualUrl: `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(url)}` },
            source: "lighthouse",
          },
        ];
      }

      throw error;
    }

    {
      const findings: ScannerFinding[] = [];

      Object.entries(categoryMap).forEach(([lighthouseCategory, findingCategory]) => {
        const category = lhr.categories[lighthouseCategory];
        const score = typeof category?.score === "number" ? Math.round(category.score * 100) : null;

        findings.push({
          category: findingCategory,
          severity: score === null ? "INFO" : score < 50 ? "HIGH" : score < 90 ? "MEDIUM" : "INFO",
          title: `Lighthouse ${category?.title ?? lighthouseCategory} score`,
          description:
            score === null
              ? `Lighthouse captured ${category?.title ?? lighthouseCategory} data.`
              : `Lighthouse scored ${category?.title ?? lighthouseCategory} at ${score}/100.`,
          impact:
            "Lighthouse gives a standardized browser-based audit for performance, accessibility, SEO, and best practices.",
          recommendation:
            score !== null && score < 90
              ? "Review the failed Lighthouse audits below and prioritize template-level fixes."
              : "Keep monitoring this score after site updates.",
          evidence: {
            provider: "Lighthouse",
            score,
            counts: score === null ? [] : [{ label: `${category?.title ?? lighthouseCategory} score`, value: score }],
            finalDisplayedUrl: lhr.finalDisplayedUrl,
            fetchTime: lhr.fetchTime,
          },
          source: "lighthouse",
        });

        category?.auditRefs
          .map((ref) => lhr.audits[ref.id] as LighthouseAudit | undefined)
          .filter((audit): audit is LighthouseAudit => Boolean(audit))
          .filter(shouldCreateAuditFinding)
          .slice(0, 14)
          .forEach((audit, index) => {
            findings.push({
              category: findingCategory,
              severity: getAuditSeverity(audit),
              title: `Lighthouse: ${audit.title ?? audit.id ?? "Audit issue"}`,
              description: stripMarkdown(audit.description ?? "Lighthouse flagged this audit for review."),
              impact: getAuditImpact(lighthouseCategory),
              recommendation: getAuditRecommendation(audit),
              evidence: {
                provider: "Lighthouse",
                auditId: audit.id,
                displayValue: audit.displayValue,
                score: audit.score,
                counts: getAuditCounts(audit),
                examples: getAuditExamples(audit.details),
              },
              source: "lighthouse",
              sortOrder: index,
            });
          });
      });

      return findings;
    }
  },
};

function shouldCreateAuditFinding(audit: LighthouseAudit) {
  if (audit.scoreDisplayMode === "notApplicable" || audit.scoreDisplayMode === "manual") {
    return false;
  }

  if (typeof audit.score !== "number") {
    return Boolean(audit.displayValue);
  }

  return audit.score < 0.9;
}

function getAuditSeverity(audit: LighthouseAudit) {
  if (typeof audit.score !== "number") {
    return "MEDIUM";
  }

  if (audit.score < 0.5) {
    return "HIGH";
  }

  if (audit.score < 0.9) {
    return "MEDIUM";
  }

  return "LOW";
}

function getAuditImpact(lighthouseCategory: string) {
  const impacts = {
    performance:
      "Performance issues can slow page load, weaken Core Web Vitals, and reduce conversions from mobile visitors.",
    accessibility:
      "Accessibility issues can block visitors using assistive technology and can create compliance risk.",
    "best-practices":
      "Best-practice failures can point to browser security, trust, and maintainability problems.",
    seo: "SEO issues can reduce how clearly search engines understand and display this page.",
  };

  return impacts[lighthouseCategory as keyof typeof impacts] ?? "This Lighthouse audit should be reviewed.";
}

function getAuditRecommendation(audit: LighthouseAudit) {
  const displayValue = audit.displayValue ? ` Lighthouse measured: ${audit.displayValue}.` : "";

  return `Fix the affected page elements or assets flagged by this Lighthouse audit.${displayValue}`;
}

function getAuditCounts(audit: LighthouseAudit) {
  const counts = [];

  if (typeof audit.score === "number") {
    counts.push({ label: "Audit score", value: Math.round(audit.score * 100) });
  }

  if (audit.displayValue) {
    const number = Number(audit.displayValue.match(/[\d.]+/)?.[0]);

    if (Number.isFinite(number)) {
      counts.push({ label: audit.displayValue.replace(String(number), "").trim() || "Measured value", value: number });
    }
  }

  return counts;
}

function getAuditExamples(details: unknown) {
  const examples = new Set<string>();

  collectDetailExamples(details, examples);

  return Array.from(examples).slice(0, 8);
}

function collectDetailExamples(value: unknown, examples: Set<string>) {
  if (examples.size >= 8 || value === null || value === undefined) {
    return;
  }

  if (typeof value === "string") {
    if (isUsefulExample(value)) {
      examples.add(value.slice(0, 220));
    }
    return;
  }

  if (typeof value !== "object") {
    return;
  }

  if (Array.isArray(value)) {
    value.slice(0, 20).forEach((item) => collectDetailExamples(item, examples));
    return;
  }

  const record = value as Record<string, unknown>;
  ["url", "nodeLabel", "snippet", "selector", "source", "wastedBytes", "totalBytes"].forEach(
    (key) => collectDetailExamples(record[key], examples),
  );

  if (Array.isArray(record.items)) {
    record.items.slice(0, 10).forEach((item) => collectDetailExamples(item, examples));
  }
}

function isUsefulExample(value: string) {
  return (
    value.startsWith("http") ||
    value.startsWith("<") ||
    value.startsWith("#") ||
    value.startsWith(".") ||
    value.includes("/")
  );
}

function stripMarkdown(value: string) {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

class PageSpeedQuotaError extends Error {}

type LighthouseReport = NonNullable<Awaited<ReturnType<typeof lighthouse>>>["lhr"];

// Where Lighthouse runs. "pagespeed" asks Google's PageSpeed Insights API to
// run it (no local Chrome, so it fits small servers like Render's 512 MB
// plans). "local" runs Chrome on this machine. Default: pagespeed on Render.
function getLighthouseMode() {
  const mode = process.env.LIGHTHOUSE_MODE;

  if (mode === "local" || mode === "pagespeed") {
    return mode;
  }

  return process.env.RENDER ? "pagespeed" : "local";
}

async function getLighthouseReport(url: string): Promise<LighthouseReport> {
  return getLighthouseMode() === "pagespeed" ? runPageSpeed(url) : runLocalLighthouse(url);
}

async function runPageSpeed(url: string): Promise<LighthouseReport> {
  const params = new URLSearchParams({ url, strategy: "mobile" });

  for (const category of ["performance", "accessibility", "seo", "best-practices"]) {
    params.append("category", category);
  }

  if (process.env.PAGESPEED_API_KEY) {
    params.set("key", process.env.PAGESPEED_API_KEY);
  }

  const response = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`, {
    signal: AbortSignal.timeout(120_000),
  });

  if ((response.status === 429 || response.status === 403) && !process.env.PAGESPEED_API_KEY) {
    throw new PageSpeedQuotaError();
  }

  if (!response.ok) {
    throw new Error(`PageSpeed Insights API failed with ${response.status}`);
  }

  const data = (await response.json()) as { lighthouseResult?: LighthouseReport };

  if (!data.lighthouseResult) {
    throw new Error("PageSpeed Insights did not return a Lighthouse report.");
  }

  return data.lighthouseResult;
}

async function runLocalLighthouse(url: string): Promise<LighthouseReport> {
  const chrome = await launch({
    // Use the Chromium that Playwright installs, so hosts without Chrome can
    // still run Lighthouse. CHROME_PATH overrides it.
    chromePath: process.env.CHROME_PATH || getPlaywrightChromiumPath(),
    chromeFlags: ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });

  try {
    const result = await lighthouse(url, {
      port: chrome.port,
      logLevel: "error",
      output: "json",
      onlyCategories: Object.keys(categoryMap),
      maxWaitForLoad: 45000,
      maxWaitForFcp: 30000,
    });

    if (!result?.lhr) {
      throw new Error("Lighthouse did not return a report.");
    }

    return result.lhr;
  } finally {
    await chrome.kill();
  }
}

function getPlaywrightChromiumPath() {
  try {
    const path = chromium.executablePath();
    return existsSync(path) ? path : undefined;
  } catch {
    return undefined;
  }
}
