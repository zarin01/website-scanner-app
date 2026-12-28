import AxeBuilder from "@axe-core/playwright";
import { SKIP_MEDIA, withBrowser } from "@/lib/browser/shared-browser";
import type { ScannerAdapter } from "@/lib/scanners/types";

export const axeAccessibilityScanner: ScannerAdapter = {
  name: "axe-accessibility",
  async run({ url }) {
    return withBrowser(async (browser) => {
      const page = await browser.newPage();
      await page.route("**/*", SKIP_MEDIA);
      await page.goto(url, { waitUntil: "load", timeout: 45000 });
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
      const results = await new AxeBuilder({ page }).analyze();

      return results.violations.map((violation, index) => ({
        category: "ADA",
        severity: violation.impact === "critical" ? "CRITICAL" : "HIGH",
        title: violation.help,
        description: violation.description,
        impact:
          "Accessibility issues can block visitors using assistive technology and can increase legal risk.",
        recommendation: violation.helpUrl,
        evidence: {
          id: violation.id,
          impact: violation.impact,
          nodes: violation.nodes.slice(0, 5).map((node) => ({
            target: node.target,
            failureSummary: node.failureSummary,
          })),
        },
        source: "axe-core",
        sortOrder: index,
      }));
    });
  },
};
