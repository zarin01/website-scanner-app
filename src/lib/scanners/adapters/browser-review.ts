import tls from "node:tls";
import { devices, type Page } from "playwright";
import { SKIP_MEDIA, withBrowser } from "@/lib/browser/shared-browser";
import { getScreenshotKey, saveScreenshot } from "@/lib/storage/screenshots";
import type { ScannerAdapter, ScannerFinding } from "@/lib/scanners/types";

type PageSignals = {
  title: string;
  h1: string[];
  heroText: string;
  ctas: string[];
  formCount: number;
  hasRecaptcha: boolean;
  captchaKinds: string[];
  hasCookieBanner: boolean;
  cookieTool: string | null;
  privacyLinks: string[];
  cookiePolicyLinks: string[];
  navLinks: string[];
  fontFamilies: string[];
  copyrightYear: number | null;
};

type MobileSignals = {
  scrollWidth: number;
  viewportWidth: number;
  smallTapTargets: number;
  smallTextBlocks: number;
};

type CertificateInfo = {
  validTo: string;
  daysLeft: number;
  issuer: string;
  subject: string;
};

const SOURCE = "browser-review";

export const browserReviewScanner: ScannerAdapter = {
  name: SOURCE,
  async run({ scanId, url }) {
    const findings: ScannerFinding[] = [];
    return withBrowser(async (browser) => {
      const desktop = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        ignoreHTTPSErrors: true,
      });
      // tsx/esbuild can wrap functions in a __name helper that does not exist in the page.
      await desktop.addInitScript("window.__name = (fn) => fn;");
      const page = await desktop.newPage();
      await page.route("**/*", SKIP_MEDIA);
      const consoleErrors: string[] = [];
      const failedRequests: string[] = [];

      page.on("console", (message) => {
        if (message.type() === "error") {
          consoleErrors.push(message.text().slice(0, 300));
        }
      });
      page.on("pageerror", (error) => {
        consoleErrors.push(`Uncaught: ${error.message}`.slice(0, 300));
      });
      page.on("requestfailed", (request) => {
        failedRequests.push(`${request.failure()?.errorText ?? "failed"} ${request.url()}`.slice(0, 300));
      });
      page.on("response", (response) => {
        if (response.status() >= 400 && response.request().resourceType() !== "document") {
          failedRequests.push(`${response.status()} ${response.url()}`.slice(0, 300));
        }
      });

      await gotoSettled(page, url);
      const signals = await collectPageSignals(page);
      const desktopKey = getScreenshotKey(scanId, url, "desktop");
      await saveScreenshot(desktopKey, await page.screenshot({ type: "jpeg", quality: 70 }));
      await desktop.close();

      const mobile = await browser.newContext({
        ...devices["iPhone 13"],
        ignoreHTTPSErrors: true,
      });
      await mobile.addInitScript("window.__name = (fn) => fn;");
      const mobilePage = await mobile.newPage();
      await mobilePage.route("**/*", SKIP_MEDIA);
      await gotoSettled(mobilePage, url);
      const mobileSignals = await collectMobileSignals(mobilePage);
      const mobileKey = getScreenshotKey(scanId, url, "mobile");
      await saveScreenshot(mobileKey, await mobilePage.screenshot({ type: "jpeg", quality: 70 }));
      await mobile.close();

      const certificate = await getCertificate(url).catch(() => null);
      const uniqueConsoleErrors = unique(consoleErrors);
      const uniqueFailedRequests = unique(failedRequests);

      findings.push({
        category: "OTHER",
        severity: "INFO",
        title: "Browser review snapshot",
        description:
          "The page was opened in a real desktop and mobile browser to capture screenshots, console output, and visible content.",
        impact:
          "This is the same first impression a visitor gets, and it feeds the maintenance review.",
        recommendation: "Use the screenshots for the design review and the grunt test.",
        evidence: {
          provider: "Playwright",
          screenshots: { desktop: desktopKey, mobile: mobileKey },
          pageSignals: signals,
          mobileSignals,
          consoleErrors: uniqueConsoleErrors.slice(0, 20),
          failedRequests: uniqueFailedRequests.slice(0, 20),
          certificate,
          counts: [
            { label: "Console errors", value: uniqueConsoleErrors.length },
            { label: "Failed requests", value: uniqueFailedRequests.length },
          ],
        },
        source: SOURCE,
      });

      if (uniqueConsoleErrors.length > 0) {
        findings.push({
          category: "TECHNICAL",
          severity: uniqueConsoleErrors.length >= 5 ? "HIGH" : "MEDIUM",
          title: "Browser console errors",
          description: `${uniqueConsoleErrors.length} JavaScript error(s) were logged while the homepage loaded.`,
          impact:
            "Console errors often mean a broken script, plugin, or tracking tag, which can quietly break forms, sliders, or analytics.",
          recommendation:
            "Open the browser console on this page, trace each error to its script or plugin, and fix or remove it.",
          evidence: {
            provider: "Playwright",
            counts: [{ label: "Console errors", value: uniqueConsoleErrors.length }],
            examples: uniqueConsoleErrors.slice(0, 8),
          },
          source: SOURCE,
        });
      }

      if (uniqueFailedRequests.length > 0) {
        findings.push({
          category: "TECHNICAL",
          severity: uniqueFailedRequests.length >= 5 ? "MEDIUM" : "LOW",
          title: "Page resources failed to load",
          description: `${uniqueFailedRequests.length} image, script, or style request(s) failed or returned an error.`,
          impact: "Missing files can leave broken images, missing styles, or features that do not work.",
          recommendation: "Remove references to missing files or restore them.",
          evidence: {
            provider: "Playwright",
            counts: [{ label: "Failed requests", value: uniqueFailedRequests.length }],
            examples: uniqueFailedRequests.slice(0, 8),
          },
          source: SOURCE,
        });
      }

      const overflow = mobileSignals.scrollWidth - mobileSignals.viewportWidth;

      if (overflow > 8) {
        findings.push({
          category: "TECHNICAL",
          severity: "HIGH",
          title: "Page scrolls sideways on mobile",
          description: `On a phone-sized screen the page is ${overflow}px wider than the screen, so visitors can drag it sideways.`,
          impact: "Sideways scrolling makes a site feel broken on phones, where most visitors arrive.",
          recommendation: "Find the element wider than the screen (often an image, table, or embed) and constrain it.",
          evidence: {
            provider: "Playwright",
            counts: [{ label: "Extra width (px)", value: overflow }],
          },
          source: SOURCE,
        });
      }

      if (mobileSignals.smallTapTargets >= 5) {
        findings.push({
          category: "TECHNICAL",
          severity: "LOW",
          title: "Small tap targets on mobile",
          description: `${mobileSignals.smallTapTargets} visible links or buttons are smaller than 32px on a phone.`,
          impact: "Small buttons are hard to tap and lead to mis-taps on mobile.",
          recommendation: "Give buttons and menu links at least 44px of tappable height on mobile.",
          evidence: {
            provider: "Playwright",
            counts: [{ label: "Small tap targets", value: mobileSignals.smallTapTargets }],
          },
          source: SOURCE,
        });
      }

      if (signals.formCount > 0 && !signals.hasRecaptcha) {
        findings.push({
          category: "FUNCTIONALITY",
          severity: "MEDIUM",
          title: "Forms have no spam protection detected",
          description: `${signals.formCount} form(s) were found, but no reCAPTCHA, hCaptcha, or Turnstile was detected.`,
          impact: "Unprotected forms attract spam submissions that bury real leads.",
          recommendation: "Add reCAPTCHA v3, Cloudflare Turnstile, or a honeypot to each form.",
          evidence: {
            provider: "Playwright",
            counts: [{ label: "Forms", value: signals.formCount }],
          },
          source: SOURCE,
        });
      } else if (signals.formCount > 0) {
        findings.push({
          category: "FUNCTIONALITY",
          severity: "INFO",
          title: "Form spam protection detected",
          description: `Spam protection found: ${signals.captchaKinds.join(", ")}.`,
          impact: "Spam protection keeps the lead inbox clean.",
          recommendation: "Submit a test entry after updates to confirm the form still sends.",
          evidence: { provider: "Playwright", captchaKinds: signals.captchaKinds },
          source: SOURCE,
        });
      }

      if (!signals.hasCookieBanner) {
        findings.push({
          category: "SECURITY",
          severity: "MEDIUM",
          title: "No cookie consent banner detected",
          description: "No cookie consent or privacy banner appeared when the page loaded.",
          impact:
            "Sites that use analytics or ad pixels may need visitor consent under privacy laws such as GDPR and CCPA.",
          recommendation: "Add a consent tool such as CookieYes, Complianz, or Termly if the site sets tracking cookies.",
          evidence: { provider: "Playwright" },
          source: SOURCE,
        });
      }

      if (signals.privacyLinks.length === 0) {
        findings.push({
          category: "SECURITY",
          severity: "MEDIUM",
          title: "Privacy policy link not found",
          description: "No privacy policy link was found on the page.",
          impact: "Forms that collect names and emails generally need a published privacy policy.",
          recommendation: "Publish a privacy policy and link it in the footer and next to forms.",
          evidence: { provider: "Playwright" },
          source: SOURCE,
        });
      }

      if (signals.copyrightYear && signals.copyrightYear < new Date().getFullYear() - 1) {
        findings.push({
          category: "WEBSITE_UPDATES",
          severity: "LOW",
          title: "Footer copyright year is out of date",
          description: `The footer shows © ${signals.copyrightYear}.`,
          impact: "An old year makes a site look unmaintained.",
          recommendation: "Make the footer year update automatically.",
          evidence: { provider: "Playwright" },
          source: SOURCE,
        });
      }

      findings.push(...getCertificateFindings(url, certificate));

      return findings;
    });
  },
};

async function gotoSettled(page: Page, url: string) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
}

async function collectPageSignals(page: Page): Promise<PageSignals> {
  return page.evaluate(() => {
    const text = (element: Element | null) =>
      (element?.textContent ?? "").replace(/\s+/g, " ").trim();
    const isVisible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const html = document.documentElement.outerHTML.toLowerCase();
    const captchaKinds = [
      html.includes("recaptcha") || html.includes("grecaptcha") ? "reCAPTCHA" : null,
      html.includes("hcaptcha") ? "hCaptcha" : null,
      html.includes("challenges.cloudflare.com/turnstile") || html.includes("cf-turnstile") ? "Turnstile" : null,
    ].filter((value): value is string => Boolean(value));
    const cookieTools: [string, string][] = [
      ["cookieyes", "CookieYes"],
      ["onetrust", "OneTrust"],
      ["cookiebot", "Cookiebot"],
      ["complianz", "Complianz"],
      ["termly", "Termly"],
      ["iubenda", "iubenda"],
      ["osano", "Osano"],
      ["cookie-notice", "Cookie Notice"],
      ["cookie-law-info", "CookieYes (GDPR Cookie Consent)"],
      ["borlabs", "Borlabs Cookie"],
    ];
    const cookieTool = cookieTools.find(([needle]) => html.includes(needle))?.[1] ?? null;
    const bannerText = Array.from(document.querySelectorAll("div, section, aside, dialog"))
      .filter((element) => {
        const style = getComputedStyle(element);
        return (style.position === "fixed" || style.position === "sticky") && isVisible(element);
      })
      .some((element) => /cookie|consent|privacy/i.test(text(element)));
    const links = Array.from(document.querySelectorAll("a"));
    const linkLabel = (link: HTMLAnchorElement) => `${text(link)} ${link.getAttribute("href") ?? ""}`;
    const viewportHeight = window.innerHeight;
    const ctas = Array.from(document.querySelectorAll("a, button"))
      .filter((element) => isVisible(element) && element.getBoundingClientRect().top < viewportHeight * 1.2)
      .map((element) => text(element))
      .filter((label) =>
        /contact|call|quote|book|schedule|get started|start|buy|shop|donate|apply|request|free|consult|demo|sign up|join|learn more/i.test(
          label,
        ),
      )
      .filter((label) => label.length > 1 && label.length < 60);
    const heroText = Array.from(document.querySelectorAll("h1, h2, p"))
      .filter((element) => isVisible(element) && element.getBoundingClientRect().top < viewportHeight)
      .map((element) => text(element))
      .filter(Boolean)
      .join(" | ")
      .slice(0, 800);
    const footerText = text(document.querySelector("footer")) || text(document.body).slice(-2000);
    const yearMatch = footerText.match(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/i);
    const fontFamilies = Array.from(
      new Set(
        Array.from(document.querySelectorAll("h1, h2, p, a, button"))
          .slice(0, 200)
          .map((element) => getComputedStyle(element).fontFamily.split(",")[0].replace(/["']/g, "").trim()),
      ),
    ).slice(0, 6);

    return {
      title: document.title,
      h1: Array.from(document.querySelectorAll("h1")).map(text).filter(Boolean).slice(0, 3),
      heroText,
      ctas: Array.from(new Set(ctas)).slice(0, 12),
      formCount: document.querySelectorAll("form").length,
      hasRecaptcha: captchaKinds.length > 0,
      captchaKinds,
      hasCookieBanner: Boolean(cookieTool) || bannerText,
      cookieTool,
      privacyLinks: links.filter((link) => /privacy/i.test(linkLabel(link))).map((link) => link.href).slice(0, 3),
      cookiePolicyLinks: links.filter((link) => /cookie/i.test(linkLabel(link))).map((link) => link.href).slice(0, 3),
      navLinks: Array.from(document.querySelectorAll("nav a, header a"))
        .map(text)
        .filter((label) => label.length > 1 && label.length < 40)
        .slice(0, 20),
      fontFamilies,
      copyrightYear: yearMatch ? Number(yearMatch[1]) : null,
    };
  });
}

async function collectMobileSignals(page: Page): Promise<MobileSignals> {
  return page.evaluate(() => {
    const targets = Array.from(document.querySelectorAll("a, button")).filter((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== "hidden" &&
        rect.top < window.innerHeight * 2 &&
        (rect.height < 32 || rect.width < 32)
      );
    });
    const smallText = Array.from(document.querySelectorAll("p, li")).filter((element) => {
      const size = Number.parseFloat(getComputedStyle(element).fontSize);
      return size > 0 && size < 12 && (element.textContent ?? "").trim().length > 20;
    });

    return {
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      smallTapTargets: targets.length,
      smallTextBlocks: smallText.length,
    };
  });
}

function getCertificate(url: string): Promise<CertificateInfo | null> {
  const parsed = new URL(url);

  if (parsed.protocol !== "https:") {
    return Promise.resolve(null);
  }

  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      { host: parsed.hostname, port: Number(parsed.port || 443), servername: parsed.hostname, timeout: 10000 },
      () => {
        const certificate = socket.getPeerCertificate();
        socket.end();

        if (!certificate?.valid_to) {
          resolve(null);
          return;
        }

        const validTo = new Date(certificate.valid_to);
        resolve({
          validTo: validTo.toISOString(),
          daysLeft: Math.floor((validTo.getTime() - Date.now()) / 86_400_000),
          issuer: String(certificate.issuer?.O ?? certificate.issuer?.CN ?? "Unknown"),
          subject: String(certificate.subject?.CN ?? parsed.hostname),
        });
      },
    );
    socket.on("error", reject);
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("TLS timeout"));
    });
  });
}

function getCertificateFindings(url: string, certificate: CertificateInfo | null): ScannerFinding[] {
  if (new URL(url).protocol !== "https:") {
    return [
      {
        category: "SECURITY",
        severity: "HIGH",
        title: "Site is not served over HTTPS",
        description: "The scanned address uses http://, so traffic is not encrypted.",
        impact: "Browsers mark non-HTTPS pages as Not Secure, which scares off visitors and hurts SEO.",
        recommendation: "Install an SSL certificate and redirect all traffic to https://.",
        source: SOURCE,
      },
    ];
  }

  if (!certificate) {
    return [];
  }

  const severity = certificate.daysLeft < 0 ? "CRITICAL" : certificate.daysLeft < 14 ? "HIGH" : certificate.daysLeft < 30 ? "MEDIUM" : "INFO";

  return [
    {
      category: "SECURITY",
      severity,
      title:
        certificate.daysLeft < 0
          ? "SSL certificate has expired"
          : certificate.daysLeft < 30
            ? "SSL certificate expires soon"
            : "SSL certificate is valid",
      description: `Issued by ${certificate.issuer}; expires ${certificate.validTo.slice(0, 10)} (${certificate.daysLeft} days).`,
      impact: "An expired certificate shows visitors a full-page security warning.",
      recommendation:
        certificate.daysLeft < 30
          ? "Renew the certificate now and confirm auto-renewal is on."
          : "No action needed. Confirm auto-renewal stays on.",
      evidence: {
        provider: "TLS",
        ...certificate,
        counts: [{ label: "Days until expiry", value: certificate.daysLeft }],
      },
      source: SOURCE,
    },
  ];
}

function unique(values: string[]) {
  return Array.from(new Set(values));
}
