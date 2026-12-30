import type { ScannerAdapter, ScannerFinding } from "@/lib/scanners/types";

// Search Atlas (https://docs.searchatlas.com). Both calls only read data for
// the domain; neither starts a site-audit crawl, so they don't use crawl budget.
//   - POST keyword.searchatlas.com/api/v1/bulk-url-metrics/  → authority, traffic, keywords, referring domains
//   - GET  sa.searchatlas.com/api/site-auditor/holistic-pillars-scores/?domain=  → technical/content/authority/UX scores
// The key goes in the X-API-Key header and comes from SEARCH_ATLAS_API_KEY.

const SOURCE = "search-atlas";

type UrlMetrics = {
  domain_authority?: number | null;
  page_authority?: number | null;
  organic_traffic?: number | null;
  referring_domains?: number | null;
  organic_keywords?: number | null;
  traffic_value?: number | null;
};

type PillarScores = {
  technical_score?: number;
  content_score?: number;
  authority_score?: number;
  ux_signal_score?: number;
  updated_at?: string | null;
};

class SearchAtlasAuthError extends Error {}

export const searchAtlasScanner: ScannerAdapter = {
  name: SOURCE,
  async run({ url }) {
    const key = process.env.SEARCH_ATLAS_API_KEY;

    if (!key) {
      return [];
    }

    const domain = new URL(url).hostname.replace(/^www\./, "");
    const [metricsResult, pillarsResult] = await Promise.allSettled([
      call<unknown>(key, "https://keyword.searchatlas.com/api/v1/bulk-url-metrics/", {
        method: "POST",
        body: JSON.stringify({ urls: [domain], include_location: false }),
      }),
      call<unknown>(
        key,
        `https://sa.searchatlas.com/api/site-auditor/holistic-pillars-scores/?domain=${encodeURIComponent(domain)}`,
        { method: "GET" },
      ),
    ]);

    if (
      [metricsResult, pillarsResult].every(
        (result) => result.status === "rejected" && result.reason instanceof SearchAtlasAuthError,
      )
    ) {
      return [
        {
          category: "SEO",
          severity: "INFO",
          title: "Search Atlas key was rejected",
          description: "Search Atlas refused the API key, so no SEO metrics were pulled.",
          impact: "The Search Atlas card stays empty until the key works.",
          recommendation: "Check SEARCH_ATLAS_API_KEY against Settings → API Keys in Search Atlas.",
          evidence: { provider: "Search Atlas", domain },
          source: SOURCE,
        },
      ];
    }

    const rawMetrics = metricsResult.status === "fulfilled" ? metricsResult.value : null;
    const rawPillars = pillarsResult.status === "fulfilled" ? pillarsResult.value : null;
    const metrics = normalizeMetrics(rawMetrics, domain);
    const pillars = normalizePillars(rawPillars);
    // What Search Atlas actually sent back (field names and status only), so a
    // shape change shows up in the report instead of a silent empty card.
    const responseInfo = {
      metrics: describeResponse(metricsResult),
      pillars: describeResponse(pillarsResult),
    };

    if (!hasMetrics(metrics) && !hasPillars(pillars)) {
      const reason = [metricsResult, pillarsResult]
        .map((result) => (result.status === "rejected" ? String((result.reason as Error).message) : null))
        .filter(Boolean)
        .join("; ");
      return [
        {
          category: "SEO",
          severity: "INFO",
          title: "Search Atlas had no numbers",
          description: `Search Atlas answered but sent no SEO numbers for ${domain}. ${reason} Replies: ${JSON.stringify(responseInfo)}`.slice(0, 900),
          impact: "The Search Atlas card stays empty for this scan.",
          recommendation: "Check the domain in Search Atlas; new or very small sites may have no data yet.",
          evidence: { provider: "Search Atlas", domain, responseInfo },
          source: SOURCE,
        },
      ];
    }

    const authority = metrics?.domain_authority ?? null;
    const finding: ScannerFinding = {
      category: "SEO",
      severity: authority !== null && authority < 20 ? "MEDIUM" : "INFO",
      title: "Search Atlas SEO metrics",
      description: [
        authority !== null ? `Domain authority ${authority}/100` : null,
        metrics?.organic_keywords != null ? `${metrics.organic_keywords.toLocaleString("en-US")} ranking keywords` : null,
        metrics?.organic_traffic != null ? `about ${metrics.organic_traffic.toLocaleString("en-US")} organic visits a month` : null,
      ]
        .filter(Boolean)
        .join(", ")
        .concat(".")
        .replace(/^\.$/, "Search Atlas returned scores for this domain."),
      impact: "Authority, rankings, and organic traffic show how easily clients find the site in search.",
      recommendation:
        authority !== null && authority < 20
          ? "Authority is low; earn links from local partners and directories and keep publishing useful pages."
          : "Track these numbers after each round of SEO work.",
      evidence: {
        provider: "Search Atlas",
        domain,
        domain_authority: authority,
        page_authority: metrics?.page_authority ?? null,
        organic_traffic: metrics?.organic_traffic ?? null,
        organic_keywords: metrics?.organic_keywords ?? null,
        referring_domains: metrics?.referring_domains ?? null,
        traffic_value: metrics?.traffic_value ?? null,
        technical_score: pillars?.technical_score ?? null,
        content_score: pillars?.content_score ?? null,
        authority_score: pillars?.authority_score ?? null,
        ux_signal_score: pillars?.ux_signal_score ?? null,
        responseInfo,
      },
      source: SOURCE,
    };

    return [finding];
  },
};

function hasPillars(pillars: PillarScores | null) {
  return Boolean(
    pillars &&
      [pillars.technical_score, pillars.content_score, pillars.authority_score, pillars.ux_signal_score].some(
        (value) => typeof value === "number",
      ),
  );
}

async function call<T>(key: string, url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "X-API-Key": key, "content-type": "application/json", accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });

  if (response.status === 401 || response.status === 403) {
    throw new SearchAtlasAuthError(`Search Atlas refused the key (${response.status})`);
  }

  if (!response.ok) {
    throw new Error(`Search Atlas ${new URL(url).pathname} failed with ${response.status}`);
  }

  return (await response.json()) as T;
}

function hasMetrics(metrics: UrlMetrics | null) {
  return Boolean(
    metrics &&
      [metrics.domain_authority, metrics.organic_traffic, metrics.organic_keywords, metrics.referring_domains].some(
        (value) => typeof value === "number",
      ),
  );
}

const METRIC_ALIASES: Record<keyof UrlMetrics, string[]> = {
  domain_authority: ["domain_authority", "domainAuthority", "domain_power", "dp", "da", "domain_rating", "dr"],
  page_authority: ["page_authority", "pageAuthority", "pa"],
  organic_traffic: ["organic_traffic", "organicTraffic", "traffic", "estimated_traffic"],
  organic_keywords: ["organic_keywords", "organicKeywords", "keywords", "keywords_count", "total_keywords"],
  referring_domains: ["referring_domains", "referringDomains", "refdomains", "ref_domains"],
  traffic_value: ["traffic_value", "trafficValue", "traffic_cost"],
};

// The docs say an array of metric objects; also accept the usual wrappers
// ({results: [...]}, {data: [...]}, or an object keyed by domain).
function normalizeMetrics(raw: unknown, domain: string): UrlMetrics | null {
  const row = pickRow(raw, domain);
  if (!row) return null;
  const result: UrlMetrics = {};
  for (const [field, aliases] of Object.entries(METRIC_ALIASES) as [keyof UrlMetrics, string[]][]) {
    result[field] = firstNumber(row, aliases);
  }
  return result;
}

function normalizePillars(raw: unknown): PillarScores | null {
  const row = pickRow(raw, "");
  if (!row) return null;
  return {
    technical_score: firstNumber(row, ["technical_score", "technical"]) ?? undefined,
    content_score: firstNumber(row, ["content_score", "content"]) ?? undefined,
    authority_score: firstNumber(row, ["authority_score", "authority"]) ?? undefined,
    ux_signal_score: firstNumber(row, ["ux_signal_score", "ux_signal", "ux"]) ?? undefined,
  };
}

function pickRow(raw: unknown, domain: string): Record<string, unknown> | null {
  if (Array.isArray(raw)) return pickRow(raw[0], domain);
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  for (const key of ["results", "data", "items", "metrics"]) {
    if (key in record && record[key] && typeof record[key] === "object") return pickRow(record[key], domain);
  }
  if (domain && record[domain] && typeof record[domain] === "object") return pickRow(record[domain], domain);
  const metricsBlock = record.metrics;
  return metricsBlock && typeof metricsBlock === "object" ? { ...record, ...(metricsBlock as object) } : record;
}

function firstNumber(row: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function describeResponse(result: PromiseSettledResult<unknown>) {
  if (result.status === "rejected") return { error: String((result.reason as Error)?.message ?? result.reason).slice(0, 160) };
  const value = result.value;
  const sample = Array.isArray(value) ? value[0] : value;
  return {
    type: Array.isArray(value) ? `array(${value.length})` : typeof value,
    fields: sample && typeof sample === "object" ? Object.keys(sample as object).slice(0, 25) : [],
  };
}
