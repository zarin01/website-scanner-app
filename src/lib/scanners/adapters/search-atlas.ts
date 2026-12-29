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
      call<UrlMetrics[]>(key, "https://keyword.searchatlas.com/api/v1/bulk-url-metrics/", {
        method: "POST",
        body: JSON.stringify({ urls: [domain], include_location: false }),
      }),
      call<PillarScores>(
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

    const metrics = metricsResult.status === "fulfilled" ? (metricsResult.value?.[0] ?? null) : null;
    const pillars = pillarsResult.status === "fulfilled" ? pillarsResult.value : null;

    if (!metrics && !hasPillars(pillars)) {
      const reason = [metricsResult, pillarsResult]
        .map((result) => (result.status === "rejected" ? String((result.reason as Error).message) : null))
        .filter(Boolean)
        .join("; ");
      throw new Error(`Search Atlas returned no data for ${domain}${reason ? `: ${reason}` : ""}`);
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
