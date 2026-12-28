import type { ScannerAdapter, ScannerFinding } from "@/lib/scanners/types";

const API_BASE = "https://gtmetrix.com/api/2.0";
const SOURCE = "gtmetrix";
const POLL_INTERVAL_MS = 3000;
const MAX_WAIT_MS = 4 * 60 * 1000;

type GtmetrixReport = {
  gtmetrix_grade?: string;
  gtmetrix_score?: number;
  performance_score?: number;
  structure_score?: number;
  largest_contentful_paint?: number;
  total_blocking_time?: number;
  cumulative_layout_shift?: number;
  fully_loaded_time?: number;
  time_to_first_byte?: number;
  page_bytes?: number;
  page_requests?: number;
};

export const gtmetrixScanner: ScannerAdapter = {
  name: SOURCE,
  async run({ url }) {
    const apiKey = process.env.GTMETRIX_API_KEY;

    if (!apiKey) {
      return [
        {
          category: "SPEED",
          severity: "INFO",
          title: "GTmetrix API key is not configured",
          description:
            "Speed is measured with Lighthouse for now. Add GTMETRIX_API_KEY to also pull the GTmetrix grade and report link.",
          impact: "GTmetrix grades are a familiar way to show clients site speed.",
          recommendation: "Add GTMETRIX_API_KEY to .env (each test uses about 1 GTmetrix credit).",
          evidence: { provider: "GTmetrix", manualUrl: "https://gtmetrix.com/" },
          source: SOURCE,
        },
      ];
    }

    const headers = {
      authorization: `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`,
      "content-type": "application/vnd.api+json",
    };
    const start = await fetch(`${API_BASE}/tests`, {
      method: "POST",
      headers,
      body: JSON.stringify({ data: { type: "test", attributes: { url, report: "lighthouse" } } }),
    });

    if (!start.ok) {
      throw new Error(`GTmetrix test could not start (HTTP ${start.status}).`);
    }

    const started = (await start.json()) as { data: { id: string } };
    const deadline = Date.now() + MAX_WAIT_MS;
    let reportId: string | null = null;

    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      const poll = await fetch(`${API_BASE}/tests/${started.data.id}`, { headers, redirect: "manual" });
      const body = poll.status === 303 ? null : ((await poll.json()) as {
        data: { attributes: { state: string; report?: string; error?: string } };
      });

      if (poll.status === 303) {
        reportId = poll.headers.get("location")?.split("/").pop() ?? null;
        break;
      }

      if (body?.data.attributes.state === "completed") {
        reportId = body.data.attributes.report ?? null;
        break;
      }

      if (body?.data.attributes.state === "error") {
        throw new Error(`GTmetrix test failed: ${body.data.attributes.error ?? "unknown error"}`);
      }
    }

    if (!reportId) {
      throw new Error("GTmetrix test did not finish within 4 minutes.");
    }

    const reportResponse = await fetch(`${API_BASE}/reports/${reportId}`, { headers });

    if (!reportResponse.ok) {
      throw new Error(`GTmetrix report could not be read (HTTP ${reportResponse.status}).`);
    }

    const report = (await reportResponse.json()) as {
      data: { attributes: GtmetrixReport; links?: { report_url?: string } };
    };

    return buildFindings(report.data.attributes, report.data.links?.report_url);
  },
};

function buildFindings(report: GtmetrixReport, reportUrl?: string): ScannerFinding[] {
  const grade = report.gtmetrix_grade ?? "?";
  const lcpSeconds = (report.largest_contentful_paint ?? 0) / 1000;
  const fullyLoadedSeconds = (report.fully_loaded_time ?? 0) / 1000;
  const pageMb = (report.page_bytes ?? 0) / 1_000_000;
  const findings: ScannerFinding[] = [
    {
      category: "SPEED",
      severity: ["A", "B"].includes(grade) ? "INFO" : grade === "C" ? "MEDIUM" : "HIGH",
      title: `GTmetrix grade ${grade}`,
      description: `GTmetrix graded the page ${grade} (performance ${report.performance_score ?? "?"}%, structure ${
        report.structure_score ?? "?"
      }%). Fully loaded in ${fullyLoadedSeconds.toFixed(1)}s, ${pageMb.toFixed(1)} MB over ${
        report.page_requests ?? "?"
      } requests.`,
      impact: "Slow pages lose visitors before they see the offer, especially on mobile.",
      recommendation: ["A", "B"].includes(grade)
        ? "Keep monitoring after updates."
        : "Work through the GTmetrix Top Issues, starting with image sizes and render-blocking scripts.",
      evidence: {
        provider: "GTmetrix",
        reportUrl,
        grade,
        // Only the numbers the report shows; the full GTmetrix payload stays in GTmetrix.
        performance_score: report.performance_score,
        structure_score: report.structure_score,
        largest_contentful_paint: report.largest_contentful_paint,
        total_blocking_time: report.total_blocking_time,
        cumulative_layout_shift: report.cumulative_layout_shift,
        fully_loaded_time: report.fully_loaded_time,
        page_bytes: report.page_bytes,
        page_requests: report.page_requests,
        counts: [
          { label: "Performance", value: report.performance_score ?? 0 },
          { label: "Structure", value: report.structure_score ?? 0 },
          { label: "LCP (s)", value: Number(lcpSeconds.toFixed(1)) },
          { label: "TBT (ms)", value: report.total_blocking_time ?? 0 },
          { label: "CLS", value: Number((report.cumulative_layout_shift ?? 0).toFixed(2)) },
          { label: "Page size (MB)", value: Number(pageMb.toFixed(1)) },
          { label: "Requests", value: report.page_requests ?? 0 },
        ],
        examples: reportUrl ? [reportUrl] : [],
      },
      source: SOURCE,
    },
  ];

  if (pageMb > 3) {
    findings.push({
      category: "SPEED",
      severity: pageMb > 6 ? "HIGH" : "MEDIUM",
      title: "GTmetrix: page weight is heavy",
      description: `The page downloads ${pageMb.toFixed(1)} MB.`,
      impact: "Large pages are slow on mobile data.",
      recommendation: "Compress and resize images, convert to WebP/AVIF, and remove unused scripts.",
      evidence: { provider: "GTmetrix", reportUrl, counts: [{ label: "Page size (MB)", value: Number(pageMb.toFixed(1)) }] },
      source: SOURCE,
    });
  }

  return findings;
}
