import type { ScannerAdapter, ScannerFinding } from "@/lib/scanners/types";

const PAGE_TIMEOUT_MS = 15000;
const FILE_TIMEOUT_MS = 5000;

type LinkSignal = {
  tag: string;
  href: string;
  text: string;
};

type DisclosureCheck = {
  path: string;
  status: number;
  label: string;
  exposed: boolean;
  evidence?: string;
};

const TRACKING_PATTERNS = [
  { label: "Google Tag Manager", pattern: /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]+/i },
  { label: "GA4", pattern: /googletagmanager\.com\/gtag\/js\?id=G-|gtag\(["']config["'],\s*["']G-/i },
  { label: "Google Ads", pattern: /AW-\d{6,}|gtag\(["']config["'],\s*["']AW-/i },
  { label: "Meta Pixel", pattern: /connect\.facebook\.net\/[^"']*fbevents\.js|fbq\(/i },
  { label: "LinkedIn Insight", pattern: /snap\.licdn\.com\/li\.lms-analytics|_linkedin_partner_id/i },
  { label: "Microsoft Clarity", pattern: /clarity\.ms\/tag|clarity\(/i },
  { label: "Hotjar", pattern: /static\.hotjar\.com|hj\(/i },
  { label: "CallRail", pattern: /callrail\.com|cdn\.callrail\.com/i },
  { label: "WhatConverts", pattern: /whatconverts\.com|wc_track/i },
] as const;

const SOCIAL_PATTERNS = [
  /facebook\.com/i,
  /instagram\.com/i,
  /linkedin\.com/i,
  /youtube\.com/i,
  /tiktok\.com/i,
  /x\.com|twitter\.com/i,
] as const;

const DISCLOSURE_PATHS = [
  { path: "/.env", label: "Environment file" },
  { path: "/.git/config", label: "Git config" },
  { path: "/wp-config.php.bak", label: "WordPress config backup" },
  { path: "/wp-content/debug.log", label: "WordPress debug log" },
  { path: "/phpinfo.php", label: "PHP info page" },
  { path: "/info.php", label: "PHP info page" },
  { path: "/backup.zip", label: "Backup archive" },
  { path: "/database.sql", label: "Database dump" },
] as const;

export const persuasionScanner: ScannerAdapter = {
  name: "client-update-persuasion",
  async run({ url }) {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      headers: {
        "user-agent": "WebsiteScannerBot/0.1",
      },
    });
    const html = await response.text();
    const finalUrl = response.url || url;
    const parsedUrl = new URL(finalUrl);
    const origin = parsedUrl.origin;
    const links = getLinks(html);
    const text = cleanText(html);
    const findings: ScannerFinding[] = [];
    const trackingSignals = getTrackingSignals(html);
    const conversionSignals = getConversionSignals(html);
    const leadSignals = getLeadSignals(html, links);
    const trustSignals = getTrustSignals(html, text, links);
    const localSignals = getLocalSignals(html, text, links);
    const contentSignals = getContentFreshnessSignals(text);
    const legacySignals = getLegacyFrontendSignals(html);
    const disclosureSignals = (await Promise.all(
      DISCLOSURE_PATHS.map((item) => checkDisclosurePath(origin, item.path, item.label)),
    )).filter((check) => check.exposed);

    findings.push({
      category: "FUNCTIONALITY",
      severity: trackingSignals.length > 0 ? "INFO" : "MEDIUM",
      title:
        trackingSignals.length > 0
          ? "Marketing tracking baseline captured"
          : "Conversion tracking was not detected",
      description:
        trackingSignals.length > 0
          ? `${trackingSignals.length} tracking or analytics signal${trackingSignals.length === 1 ? "" : "s"} were detected.`
          : "The page source did not show common analytics, ad tracking, call tracking, or behavior tracking scripts.",
      impact:
        trackingSignals.length > 0
          ? "Tracking tools help prove which website updates, campaigns, and lead paths are producing results."
          : "The client may be spending time or money on the site without knowing which visits become calls, forms, bookings, or leads.",
      recommendation:
        trackingSignals.length > 0
          ? "Confirm GA4/GTM goals, form submits, phone taps, booking clicks, and ad conversions are configured."
          : "Add GA4 and Google Tag Manager, then track form submissions, phone taps, mail clicks, quote buttons, booking clicks, and ad conversions.",
      evidence: {
        counts: [
          { label: "Tracking signals", value: trackingSignals.length },
          { label: "Lead action signals", value: leadSignals.length },
          { label: "Conversion event signals", value: conversionSignals.length },
        ],
        examples:
          trackingSignals.length > 0
            ? trackingSignals
            : leadSignals.slice(0, 8),
      },
      source: "client-update-persuasion",
    });

    if (trackingSignals.length > 0 && leadSignals.length > 0 && conversionSignals.length === 0) {
      findings.push({
        category: "FUNCTIONALITY",
        severity: "MEDIUM",
        title: "Lead actions may not be tracked as conversions",
        description:
          "The page has lead actions and tracking scripts, but the scanner did not find obvious conversion-event code.",
        impact:
          "The client may see traffic numbers without knowing which calls, form submits, bookings, or quote clicks are actually working.",
        recommendation:
          "Add named conversion events for each high-value action and connect them to GA4, Ads, CRM, or call-tracking reports.",
        evidence: {
          counts: [
            { label: "Lead action signals", value: leadSignals.length },
            { label: "Conversion event signals", value: conversionSignals.length },
          ],
          examples: leadSignals.slice(0, 8),
        },
        source: "client-update-persuasion",
      });
    }

    const missingTrustSignals = getMissingTrustSignals(trustSignals);

    if (missingTrustSignals.length >= 3) {
      findings.push({
        category: "SEO",
        severity: "LOW",
        title: "Trust signals could be stronger",
        description: `${missingTrustSignals.length} common credibility signal${missingTrustSignals.length === 1 ? "" : "s"} were not detected on the scanned page.`,
        impact:
          "Visitors are more likely to contact a business when contact details, policies, reviews, and social proof are easy to confirm.",
        recommendation:
          "Add or improve visible contact details, privacy policy, review/testimonial proof, social links, business hours, and location details where relevant.",
        evidence: {
          counts: [
            { label: "Trust signals found", value: trustSignals.length },
            { label: "Trust signals missing", value: missingTrustSignals.length },
          ],
          examples: missingTrustSignals.slice(0, 8),
        },
        source: "client-update-persuasion",
      });
    }

    if (localSignals.length > 0 && !hasLocalBusinessSchema(html)) {
      findings.push({
        category: "SEO",
        severity: "LOW",
        title: "LocalBusiness schema was not detected",
        description:
          "The page has local business signals, but the scanner did not find LocalBusiness-style structured data.",
        impact:
          "Local schema helps search engines understand the business name, location, phone, hours, and service area.",
        recommendation:
          "Add LocalBusiness, Organization, or relevant subtype schema with consistent name, address, phone, URL, hours, and sameAs links.",
        evidence: {
          counts: [{ label: "Local signals found", value: localSignals.length }],
          examples: localSignals.slice(0, 8),
        },
        source: "client-update-persuasion",
      });
    }

    if (contentSignals.length > 0) {
      findings.push({
        category: "SEO",
        severity: contentSignals.some((signal) => /placeholder|lorem|under construction/i.test(signal))
          ? "MEDIUM"
          : "LOW",
        title: "Stale or placeholder content cues found",
        description:
          "The scanned page includes content cues that can make the website feel outdated or unfinished.",
        impact:
          "Outdated copyright years, old dates, and placeholder wording can make visitors question whether the business is active.",
        recommendation:
          "Update stale dates, remove placeholder copy, refresh old promotions/events, and make the content match the current business offer.",
        evidence: {
          counts: [{ label: "Freshness cues", value: contentSignals.length }],
          examples: contentSignals.slice(0, 8),
        },
        source: "client-update-persuasion",
      });
    }

    if (legacySignals.length > 0) {
      findings.push({
        category: "WEBSITE_UPDATES",
        severity: legacySignals.some((signal) => /outdated|old|legacy/i.test(signal))
          ? "MEDIUM"
          : "LOW",
        title: "Legacy frontend libraries detected",
        description:
          "The page appears to load older or maintenance-heavy frontend libraries.",
        impact:
          "Older frontend libraries can increase maintenance work, slow pages down, and create compatibility or security review needs.",
        recommendation:
          "Audit whether these scripts are still needed, update them when possible, and remove unused frontend libraries during the site refresh.",
        evidence: {
          counts: [{ label: "Legacy frontend signals", value: legacySignals.length }],
          examples: legacySignals.slice(0, 8),
        },
        source: "client-update-persuasion",
      });
    }

    if (disclosureSignals.length > 0) {
      findings.push({
        category: "SECURITY",
        severity: disclosureSignals.some((signal) =>
          ["/.env", "/.git/config", "/wp-config.php.bak", "/database.sql"].includes(signal.path),
        )
          ? "CRITICAL"
          : "HIGH",
        title: "Potentially sensitive public files detected",
        description:
          "The scanner found public paths that appear to expose configuration, backup, debug, or diagnostic files.",
        impact:
          "Public backup, debug, config, or database files can expose credentials, internal paths, or sensitive operational details.",
        recommendation:
          "Remove the exposed files, block access at the server/CDN level, rotate any exposed secrets, and rescan.",
        evidence: {
          counts: [{ label: "Sensitive file signals", value: disclosureSignals.length }],
          examples: disclosureSignals.map((signal) =>
            `${signal.status}: ${signal.label} at ${signal.path}`,
          ),
        },
        source: "client-update-persuasion",
      });
    }

    const estimatedHours = estimateWeeklyAiSavings({
      leadSignalCount: leadSignals.length,
      hasChatbot: /chat|bot|assistant|intercom|drift|tawk|crisp|zendesk/i.test(html),
      hasFaqOrSupport: /faq|frequently asked|support|help|questions/i.test(text),
    });

    if (estimatedHours > 0) {
      findings.push({
        category: "AI_OPPORTUNITIES",
        severity: estimatedHours >= 5 ? "MEDIUM" : "LOW",
        title: "AI automation time-savings estimate",
        description:
          "The site has visible visitor actions or support paths that could be supported by AI automation.",
        impact:
          `A practical assistant or intake flow could save an estimated ${estimatedHours}-${estimatedHours + 2} staff hour${estimatedHours === 1 ? "" : "s"} per week by handling repeat questions, intake, routing, and follow-up summaries.`,
        recommendation:
          "Use the website update to add AI-assisted intake, FAQ answers, booking guidance, after-hours support, and clean staff handoff summaries.",
        evidence: {
          counts: [
            { label: "Estimated weekly hours saved", value: estimatedHours },
            { label: "Lead/action signals", value: leadSignals.length },
          ],
          examples: leadSignals.slice(0, 8),
        },
        source: "client-update-persuasion",
      });
    }

    return findings;
  },
};

function getTrackingSignals(html: string) {
  return uniqueValues(
    TRACKING_PATTERNS.filter(({ pattern }) => pattern.test(html)).map(
      ({ label }) => label,
    ),
  );
}

function getConversionSignals(html: string) {
  const signals = [];

  if (/gtag\(["']event["']/i.test(html)) {
    signals.push("GA4 event code detected");
  }

  if (/dataLayer\.push\(\s*\{[^}]*event/i.test(html)) {
    signals.push("GTM dataLayer event detected");
  }

  if (/fbq\(["']track(?:Custom)?["']/i.test(html)) {
    signals.push("Meta Pixel event code detected");
  }

  if (/conversion|generate_lead|lead|form_submit|contact|book(?:ing)?|schedule|quote/i.test(html)) {
    signals.push("Lead/conversion wording appears near scripts or markup");
  }

  return uniqueValues(signals);
}

function getLeadSignals(html: string, links: LinkSignal[]) {
  const forms = html.match(/<form\b[\s\S]*?<\/form>/gi) ?? [];
  const signals = [
    ...forms
      .filter((form) => /contact|quote|estimate|book|schedule|appointment|lead|request|subscribe|newsletter/i.test(form))
      .map((form) => `Lead form: ${summarizeHtml(form)}`),
    ...links
      .filter((link) => /^(tel:|mailto:)/i.test(link.href))
      .map((link) => `${link.href.startsWith("tel:") ? "Phone" : "Email"} link: ${link.href}`),
    ...links
      .filter((link) => /contact|quote|estimate|book|schedule|appointment|consult|apply|register|donate|buy/i.test(`${link.text} ${link.href}`))
      .map((link) => `${link.text || "Action link"}: ${link.href}`),
  ];

  return uniqueValues(signals);
}

function getTrustSignals(html: string, text: string, links: LinkSignal[]) {
  const signals = [];

  if (/privacy policy/i.test(text) || links.some((link) => /privacy/i.test(`${link.text} ${link.href}`))) {
    signals.push("Privacy policy");
  }

  if (/terms|conditions|refund|shipping/i.test(text) || links.some((link) => /terms|conditions/i.test(`${link.text} ${link.href}`))) {
    signals.push("Terms or policy details");
  }

  if (/review|testimonial|case stud|success stor|google rating|stars?/i.test(text)) {
    signals.push("Reviews or testimonials");
  }

  if (links.some((link) => SOCIAL_PATTERNS.some((pattern) => pattern.test(link.href)))) {
    signals.push("Social profile links");
  }

  if (/\btel:/i.test(html) || /\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/.test(text)) {
    signals.push("Phone contact");
  }

  if (hasAddressSignal(text)) {
    signals.push("Address/location text");
  }

  if (/hours|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?/i.test(text)) {
    signals.push("Business hours");
  }

  if (/google\.com\/maps|maps\.google|bing\.com\/maps|openstreetmap/i.test(html)) {
    signals.push("Map embed or map link");
  }

  return uniqueValues(signals);
}

function getMissingTrustSignals(signals: string[]) {
  const expected = [
    "Privacy policy",
    "Reviews or testimonials",
    "Phone contact",
    "Address/location text",
    "Business hours",
    "Social profile links",
  ];

  return expected.filter((signal) => !signals.includes(signal));
}

function getLocalSignals(html: string, text: string, links: LinkSignal[]) {
  const signals = getTrustSignals(html, text, links).filter((signal) =>
    /Phone|Address|hours|Map/i.test(signal),
  );

  if (/service area|near me|locally owned|serving [A-Z][a-z]+|city of|county/i.test(text)) {
    signals.push("Local/service-area wording");
  }

  return uniqueValues(signals);
}

function hasLocalBusinessSchema(html: string) {
  return /"@type"\s*:\s*"[^"]*(LocalBusiness|Organization|ProfessionalService|Store|Restaurant|MedicalBusiness|HomeAndConstructionBusiness)/i.test(
    html,
  );
}

function getContentFreshnessSignals(text: string) {
  const currentYear = new Date().getFullYear();
  const signals = [];
  const copyrightYears = Array.from(
    text.matchAll(/(?:copyright|\(c\)|©)\s*(?:\d{4}\s*[-–]\s*)?((?:20|19)\d{2})/gi),
  )
    .map((match) => Number(match[1]))
    .filter((year) => Number.isInteger(year));
  const latestCopyrightYear = Math.max(...copyrightYears, 0);

  if (latestCopyrightYear > 0 && latestCopyrightYear < currentYear) {
    signals.push(`Copyright year appears outdated: ${latestCopyrightYear}`);
  }

  const oldYears = uniqueValues(
    Array.from(text.matchAll(/\b(20[0-9]{2})\b/g))
      .map((match) => Number(match[1]))
      .filter((year) => year > 2008 && year < currentYear - 1)
      .map((year) => String(year)),
  );

  oldYears.slice(0, 4).forEach((year) => signals.push(`Older year appears in content: ${year}`));

  [
    { label: "Coming soon text", pattern: /coming soon/i },
    { label: "Under construction text", pattern: /under construction/i },
    { label: "Placeholder lorem ipsum text", pattern: /lorem ipsum|dummy text|sample text/i },
    { label: "Default sample page text", pattern: /sample page|just another wordpress site/i },
  ].forEach(({ label, pattern }) => {
    if (pattern.test(text)) {
      signals.push(label);
    }
  });

  return uniqueValues(signals);
}

function getLegacyFrontendSignals(html: string) {
  const assetUrls = Array.from(
    html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/gi),
  ).map((match) => match[1]);
  const signals = [];

  assetUrls.forEach((asset) => {
    const jquery = asset.match(/jquery(?:\.min)?[-.]([0-9]+(?:\.[0-9]+){1,2})/i);
    const bootstrap = asset.match(/bootstrap(?:\.bundle)?(?:\.min)?[-.]([0-9]+(?:\.[0-9]+){1,2})/i);
    const fontAwesome = asset.match(/font-?awesome(?:\.min)?[-.]([0-9]+(?:\.[0-9]+){1,2})/i);

    if (jquery && compareVersions(jquery[1], "3.7.0") < 0) {
      signals.push(`Outdated jQuery visible: ${jquery[1]}`);
    }

    if (bootstrap && compareVersions(bootstrap[1], "5.3.0") < 0) {
      signals.push(`Older Bootstrap visible: ${bootstrap[1]}`);
    }

    if (fontAwesome && compareVersions(fontAwesome[1], "6.0.0") < 0) {
      signals.push(`Older Font Awesome visible: ${fontAwesome[1]}`);
    }

    if (/moment(?:\.min)?\.js/i.test(asset)) {
      signals.push("Moment.js dependency visible");
    }
  });

  if (/jquery-migrate/i.test(html)) {
    signals.push("jQuery Migrate dependency visible");
  }

  return uniqueValues(signals);
}

async function checkDisclosurePath(
  origin: string,
  path: string,
  label: string,
): Promise<DisclosureCheck> {
  const url = `${origin}${path}`;

  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
      headers: {
        "user-agent": "WebsiteScannerBot/0.1",
        range: "bytes=0-2048",
      },
    });
    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text().catch(() => "");
    const evidence = summarizeHtml(text);
    const exposed = response.ok && looksLikeSensitiveFile(path, contentType, text);

    return {
      path,
      status: response.status,
      label,
      exposed,
      evidence: exposed ? evidence : undefined,
    };
  } catch {
    return {
      path,
      status: 0,
      label,
      exposed: false,
    };
  }
}

function looksLikeSensitiveFile(path: string, contentType: string, text: string) {
  const sample = text.slice(0, 2048);

  if (path === "/.env") {
    return /\b[A-Z0-9_]{3,}\s*=\s*["']?[^"'\s]+/i.test(sample);
  }

  if (path === "/.git/config") {
    return /\[core\]|\[remote "origin"\]/i.test(sample);
  }

  if (/wp-config/i.test(path)) {
    return /DB_NAME|DB_USER|DB_PASSWORD|AUTH_KEY|wp-config/i.test(sample);
  }

  if (/debug\.log/i.test(path)) {
    return /PHP (Fatal|Warning|Notice)|Stack trace|WordPress database error/i.test(sample);
  }

  if (/phpinfo|info\.php/i.test(path)) {
    return /phpinfo\(\)|PHP Version|<title>phpinfo/i.test(sample);
  }

  if (/\.zip$/i.test(path)) {
    return /zip|octet-stream/i.test(contentType);
  }

  if (/\.sql$/i.test(path)) {
    return /CREATE TABLE|INSERT INTO|-- MySQL dump|PostgreSQL database dump/i.test(sample);
  }

  return false;
}

function estimateWeeklyAiSavings({
  leadSignalCount,
  hasChatbot,
  hasFaqOrSupport,
}: {
  leadSignalCount: number;
  hasChatbot: boolean;
  hasFaqOrSupport: boolean;
}) {
  let estimate = 0;

  if (leadSignalCount > 0) {
    estimate += Math.min(4, Math.ceil(leadSignalCount / 2));
  }

  if (!hasChatbot && leadSignalCount > 0) {
    estimate += 2;
  }

  if (hasFaqOrSupport) {
    estimate += 2;
  }

  return Math.min(10, estimate);
}

function getLinks(html: string): LinkSignal[] {
  const links = html.match(/<a\b[\s\S]*?<\/a>/gi) ?? [];

  return links
    .map((tag) => ({
      tag,
      href: getAttribute(tag, "href") ?? "",
      text: cleanText(tag),
    }))
    .filter((link) => link.href);
}

function getAttribute(tag: string, name: string) {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1];
}

function hasAddressSignal(text: string) {
  return /\b\d{1,6}\s+[A-Za-z0-9.' -]+\s+(street|st\.?|avenue|ave\.?|road|rd\.?|drive|dr\.?|lane|ln\.?|boulevard|blvd\.?|suite|ste\.?)\b/i.test(
    text,
  );
}

function compareVersions(first: string, second: string) {
  const firstParts = first.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const secondParts = second.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const maxLength = Math.max(firstParts.length, secondParts.length);

  for (let index = 0; index < maxLength; index += 1) {
    const difference = (firstParts[index] ?? 0) - (secondParts[index] ?? 0);

    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}

function cleanText(value: string) {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function uniqueValues(values: string[]) {
  return values
    .filter(Boolean)
    .filter((value, index, allValues) => allValues.indexOf(value) === index)
    .slice(0, 50);
}

function summarizeHtml(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 220);
}
