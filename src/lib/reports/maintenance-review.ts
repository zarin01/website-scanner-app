import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { withFindings } from "@/lib/storage/finding-archive";
import { readScreenshot } from "@/lib/storage/screenshots";

export const MAINTENANCE_REVIEW_TITLE = "Website Maintenance Review";
const DEFAULT_MODEL = "claude-opus-5-5";

const reviewItemSchema = z.object({
  criterion: z.string(),
  status: z.enum(["good", "needs_attention", "issue", "not_checked"]),
  notes: z.string(),
});

const reviewSchema = z.object({
  overview: z.string(),
  gruntTest: z.object({
    passes: z.boolean(),
    whatTheyDo: z.string(),
    notes: z.string(),
  }),
  sections: z.array(
    z.object({
      title: z.string(),
      items: z.array(reviewItemSchema),
    }),
  ),
  recommendations: z.object({
    workingWell: z.array(z.string()),
    improvements: z.array(
      z.object({
        title: z.string(),
        detail: z.string(),
        priority: z.enum(["high", "medium", "low"]),
      }),
    ),
    futureOpportunities: z.array(z.string()),
  }),
});

export type ReviewStatus = z.infer<typeof reviewItemSchema>["status"];
export type MaintenanceReview = z.infer<typeof reviewSchema> & {
  website: string;
  generatedBy: "claude" | "rules";
  model?: string;
  generatedAt: string;
  note?: string;
};

type CriterionDefinition = {
  label: string;
  match?: RegExp;
  categories?: string[];
};

// The review criteria, in the order and wording the agency uses.
export const REVIEW_CRITERIA: { title: string; criteria: CriterionDefinition[] }[] = [
  {
    title: "1. Conversion & User Experience",
    criteria: [
      { label: "Clear calls-to-action (CTAs)", match: /call to action|cta|contact action|lead action|conversion/i },
      { label: "Contact forms and lead generation", match: /\bforms?\b|\blead (intake|actions?)\b|contact action/i },
      { label: "Navigation and ease of use", match: /navigation|menu|internal links|placeholder/i },
      { label: "Content clarity and readability", match: /content cues|readab|stale|heading|trust signal|small text/i },
      { label: "Overall user experience (UX)", match: /tap target|layout shift|sideways|interactive/i },
      { label: 'Quick "Grunt Test" (Can visitors quickly understand what you do?)' },
    ],
  },
  {
    title: "2. Technical Health",
    criteria: [
      { label: "Site speed and performance", categories: ["SPEED"] },
      { label: "Mobile responsiveness", match: /mobile|viewport|sideways|tap target/i },
      { label: "Browser console errors", match: /console|failed to load/i },
      { label: "Form functionality and reCAPTCHA", match: /spam protection|\bforms?\b/i },
      { label: "SSL certificate and security updates", match: /ssl|https|certificate|version is exposed|outdated|security headers|mixed content/i },
      { label: "ADA accessibility overview", categories: ["ADA"] },
      { label: "Cookie policy and privacy compliance", match: /cookie|privacy/i },
    ],
  },
  {
    title: "3. Design Review",
    criteria: [
      { label: "Overall visual quality" },
      { label: "Brand consistency" },
      { label: "Outdated design elements", match: /legacy frontend|copyright year|outdated/i },
      { label: "Mobile presentation", match: /mobile|sideways|tap target/i },
      { label: "Opportunities for design improvements" },
    ],
  },
];

type ScanForReview = Prisma.ScanGetPayload<{ include: { urls: true; findings: true } }>;

export async function generateMaintenanceReview(scanId: string) {
  const scan = withFindings(await prisma.scan.findUnique({
    where: { id: scanId },
    include: {
      urls: { orderBy: { createdAt: "asc" } },
      findings: { orderBy: [{ category: "asc" }, { severity: "desc" }, { sortOrder: "asc" }] },
    },
  }));

  if (!scan) {
    throw new Error(`Scan ${scanId} was not found.`);
  }

  let review: MaintenanceReview;

  try {
    review = await generateWithClaude(scan);
  } catch (error) {
    review = buildRuleBasedReview(scan);
    review.note = describeAiFailure(error);
    console.warn("Maintenance review fell back to the rule-based draft.", review.note);
  }

  await prisma.report.deleteMany({
    where: { scanId, format: "JSON", title: MAINTENANCE_REVIEW_TITLE },
  });

  return prisma.report.create({
    data: {
      scanId,
      audience: "CLIENT",
      format: "JSON",
      title: MAINTENANCE_REVIEW_TITLE,
      summary: review.overview,
      content: review as unknown as Prisma.InputJsonValue,
    },
  });
}

export async function getMaintenanceReview(scanId: string) {
  const report = await prisma.report.findFirst({
    where: { scanId, format: "JSON", title: MAINTENANCE_REVIEW_TITLE },
    orderBy: { createdAt: "desc" },
  });

  return (report?.content as MaintenanceReview | undefined) ?? null;
}

function hasClaudeCredentials() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
}

async function generateWithClaude(scan: ScanForReview): Promise<MaintenanceReview> {
  if (!hasClaudeCredentials()) {
    throw new MissingKeyError();
  }

  const client = new Anthropic();
  const model = process.env.REVIEW_MODEL || DEFAULT_MODEL;
  const website = getWebsite(scan);
  const screenshots = await loadScreenshots(scan);
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];

  screenshots.forEach(({ kind, data }) => {
    content.push({ type: "text", text: `${kind} screenshot of the homepage (above the fold):` });
    content.push({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: data.toString("base64") },
    });
  });
  content.push({ type: "text", text: buildReviewRequest(scan) });

  const response = await client.beta.messages.parse({
    model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(reviewSchema) },
    system:
      "You write website maintenance reviews for a web design agency. Base every statement on the scan data and screenshots provided. If the data does not cover a criterion, mark it not_checked and say what someone should check by hand. Write for the client: plain language, specific, no jargon, no filler.",
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`The AI review did not return a usable result (stop reason: ${response.stop_reason}).`);
  }

  return {
    ...response.parsed_output,
    website,
    generatedBy: "claude",
    model: response.model,
    generatedAt: new Date().toISOString(),
  };
}

function buildReviewRequest(scan: ScanForReview) {
  return `${buildManualPrompt(scan)}

Fill in every criterion above, in the same order and with the same wording, as the sections of your answer. Use the screenshots for the design review and the grunt test. Recommendations: list what is working well, the recommended improvements prioritized by impact (high first), and future enhancement opportunities.`;
}

/** The full prompt, criteria, and scan data. Used for the AI call and for the "copy prompt" button. */
export function buildManualPrompt(scan: ScanForReview) {
  const agency = process.env.REPORT_AGENCY_NAME || "steckinsights.com";
  const criteriaText = REVIEW_CRITERIA.map(
    (section) => `${section.title}\n${section.criteria.map((criterion) => criterion.label).join("\n")}`,
  ).join("\n");

  return `I am running maintenance reviews for websites for ${agency}. These are clients that we host their sites and/or have an ongoing relationship with. We have either done designs on these sites, or we have done ongoing work with these clients. Here is the maintenance review.

Website Maintenance Review
As part of your website maintenance plan, we perform a periodic health check to ensure your website remains secure, optimized, and effective. During each review, we evaluate the following key areas and provide recommendations where improvements can be made.
${criteriaText}
4. Recommendations
A brief summary of findings, prioritized by impact:
✅ What's working well
⚠ Recommended improvements
🚀 Future enhancement opportunities

Website: ${getWebsite(scan)}

Automated scan data (GTmetrix/Lighthouse speed, WAVE/Lighthouse accessibility, SEO checks, browser checks):
${buildFindingsDigest(scan)}`;
}

function buildFindingsDigest(scan: ScanForReview) {
  const lines = scan.findings
    .filter((finding) => !/not configured|need api keys/i.test(finding.title))
    .slice(0, 140)
    .map((finding) => {
      const counts = getCounts(finding.evidence)
        .map((count) => `${count.label}: ${count.value}`)
        .join(", ");
      return `- [${finding.category} / ${finding.severity}] ${finding.title}: ${finding.description}${counts ? ` (${counts})` : ""}`;
    });
  const browser = scan.findings.find((finding) => finding.title === "Browser review snapshot");
  const evidence = isRecord(browser?.evidence) ? browser.evidence : null;
  const signals = isRecord(evidence?.pageSignals) ? evidence.pageSignals : null;
  const extra = signals
    ? `\nVisible homepage content:\n- Page title: ${signals.title}\n- H1: ${toList(signals.h1)}\n- Above-the-fold text: ${signals.heroText}\n- CTA labels: ${toList(signals.ctas)}\n- Navigation: ${toList(signals.navLinks)}\n- Fonts: ${toList(signals.fontFamilies)}\n- Console errors: ${toList(evidence?.consoleErrors).slice(0, 600) || "none"}`
    : "";

  return `${lines.join("\n")}${extra}`;
}

export function buildRuleBasedReview(scan: ScanForReview): MaintenanceReview {
  const findings = scan.findings.filter(
    (finding) => !/not configured|need api keys|did not complete|snapshot|baseline captured/i.test(finding.title),
  );
  const browser = scan.findings.find((finding) => finding.title === "Browser review snapshot");
  const signals = isRecord(browser?.evidence) && isRecord(browser.evidence.pageSignals) ? browser.evidence.pageSignals : null;
  const headline = toList(signals?.h1) || String(signals?.title ?? "");

  const sections = REVIEW_CRITERIA.map((section) => ({
    title: section.title,
    items: section.criteria.map((criterion) => {
      if (criterion.label.startsWith('Quick "Grunt Test"')) {
        return {
          criterion: criterion.label,
          status: "not_checked" as const,
          notes: headline
            ? `Main headline: "${headline}". Check by hand that a first-time visitor understands what the business does within 5 seconds.`
            : "No headline was found above the fold. Check by hand.",
        };
      }

      const matched = findings.filter(
        (finding) =>
          criterion.categories?.includes(finding.category) || (criterion.match ? criterion.match.test(finding.title) : false),
      );

      if (matched.length === 0) {
        const automated = Boolean(criterion.match || criterion.categories);
        return {
          criterion: criterion.label,
          status: automated ? ("good" as const) : ("not_checked" as const),
          notes: automated ? "No issues were flagged by the automated checks." : "Review by hand using the screenshots.",
        };
      }

      const worst = matched.reduce((current, finding) =>
        severityRank(finding.severity) > severityRank(current.severity) ? finding : current,
      );
      const rank = severityRank(worst.severity);

      return {
        criterion: criterion.label,
        status: rank >= 3 ? ("issue" as const) : rank >= 1 ? ("needs_attention" as const) : ("good" as const),
        notes: matched
          .filter((finding) => severityRank(finding.severity) >= 1)
          .slice(0, 3)
          .map((finding) => finding.title)
          .join("; ") || worst.description,
      };
    }),
  }));

  const improvements = findings
    .filter((finding) => severityRank(finding.severity) >= 2)
    .sort((first, second) => severityRank(second.severity) - severityRank(first.severity))
    .slice(0, 10)
    .map((finding) => ({
      title: finding.title,
      detail: finding.recommendation ?? finding.description,
      priority: severityRank(finding.severity) >= 3 ? ("high" as const) : ("medium" as const),
    }));
  const workingWell = sections
    .flatMap((section) => section.items)
    .filter((item) => item.status === "good")
    .map((item) => `${item.criterion}: ${item.notes}`);

  return {
    website: getWebsite(scan),
    overview: `Automated draft built from ${findings.length} scan findings. ${improvements.filter((item) => item.priority === "high").length} high-priority item(s) need attention. Add an Anthropic API key for a written review with design notes.`,
    gruntTest: {
      passes: false,
      whatTheyDo: headline || "Not determined",
      notes: "Needs a manual check or the AI review.",
    },
    sections,
    recommendations: {
      workingWell,
      improvements,
      futureOpportunities: findings
        .filter((finding) => finding.category === "AI_OPPORTUNITIES")
        .slice(0, 4)
        .map((finding) => finding.title),
    },
    generatedBy: "rules",
    generatedAt: new Date().toISOString(),
  };
}

async function loadScreenshots(scan: ScanForReview) {
  const browser = scan.findings.find((finding) => finding.title === "Browser review snapshot");
  const keys = isRecord(browser?.evidence) && isRecord(browser.evidence.screenshots) ? browser.evidence.screenshots : {};
  const result: { kind: string; data: Buffer }[] = [];

  for (const kind of ["desktop", "mobile"]) {
    const key = keys[kind];
    const data = typeof key === "string" ? await readScreenshot(key) : null;

    if (data) {
      result.push({ kind: kind === "desktop" ? "Desktop" : "Mobile", data });
    }
  }

  return result;
}

class MissingKeyError extends Error {
  constructor() {
    super("No Anthropic API key is set.");
  }
}

function describeAiFailure(error: unknown) {
  if (error instanceof MissingKeyError) {
    return "Rule-based draft. Add ANTHROPIC_API_KEY to .env for the AI-written review.";
  }

  if (error instanceof Anthropic.AuthenticationError) {
    return "Rule-based draft. The Anthropic API key was rejected; check ANTHROPIC_API_KEY.";
  }

  if (error instanceof Anthropic.RateLimitError) {
    return "Rule-based draft. The AI service was rate limited; use Regenerate in a minute.";
  }

  if (error instanceof Anthropic.APIError) {
    return `Rule-based draft. The AI service returned an error (${error.status ?? "unknown"}).`;
  }

  return `Rule-based draft. The AI review failed: ${error instanceof Error ? error.message : "unknown error"}`;
}

function getWebsite(scan: ScanForReview) {
  return scan.urls[0]?.finalUrl ?? scan.urls[0]?.normalizedUrl ?? scan.urls[0]?.url ?? "";
}

function severityRank(severity: string) {
  return { INFO: 0, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 }[severity] ?? 0;
}

function getCounts(evidence: unknown) {
  if (!isRecord(evidence) || !Array.isArray(evidence.counts)) {
    return [];
  }

  return evidence.counts.filter(isRecord).slice(0, 4) as { label: unknown; value: unknown }[];
}

function toList(value: unknown) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string").join(", ") : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
