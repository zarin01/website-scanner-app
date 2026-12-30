import { Prisma } from "@/generated/prisma/client";
import { FindingCategory, FindingSeverity } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db/prisma";
import { generateMaintenanceReview } from "@/lib/reports/maintenance-review";
import { clipText, compactEvidence } from "@/lib/storage/compact";
import { archiveScanFindings } from "@/lib/storage/finding-archive";
import { browserReviewScanner } from "@/lib/scanners/adapters/browser-review";
import { functionalityScanner } from "@/lib/scanners/adapters/functionality";
import { gtmetrixScanner } from "@/lib/scanners/adapters/gtmetrix";
import { lighthouseScanner } from "@/lib/scanners/adapters/lighthouse";
import { searchAtlasScanner } from "@/lib/scanners/adapters/search-atlas";
import { persuasionScanner } from "@/lib/scanners/adapters/persuasion";
import { reputationScanner } from "@/lib/scanners/adapters/reputation";
import { technicalScanner } from "@/lib/scanners/adapters/technical";
import { waveAccessibilityScanner } from "@/lib/scanners/adapters/wave";
import {
  getScanFailureLogContext,
  getScanFailurePresentation,
} from "@/lib/scanners/error-formatting";
import type { ScannerFinding } from "@/lib/scanners/types";

type ScanConfig = {
  includeSubpages?: boolean;
  maxPages?: number;
};

export async function processScan(scanId: string) {
  const scan = await prisma.scan.findUnique({
    where: { id: scanId },
    include: { urls: true },
  });

  if (!scan) {
    throw new Error(`Scan ${scanId} was not found.`);
  }

  const config = (scan.config ?? {}) as ScanConfig;
  const startedAt = new Date();
  let failedUrlCount = 0;
  let findingCount = 0;

  await prisma.scan.update({
    where: { id: scanId },
    data: {
      status: "RUNNING",
      startedAt,
      finishedAt: null,
    },
  });

  await prisma.finding.deleteMany({ where: { scanId } });

  for (const scannedUrl of scan.urls) {
    await prisma.scannedUrl.update({
      where: { id: scannedUrl.id },
      data: {
        status: "RUNNING",
        startedAt: new Date(),
        error: null,
      },
    });

    try {
      const scannerContext = {
        scanId,
        url: scannedUrl.normalizedUrl,
        maxPages: config.maxPages ?? 25,
        includeSubpages: config.includeSubpages ?? false,
      };
      const scanners = [
        technicalScanner,
        functionalityScanner,
        persuasionScanner,
        waveAccessibilityScanner,
        lighthouseScanner,
        gtmetrixScanner,
        browserReviewScanner,
        reputationScanner,
        searchAtlasScanner,
      ];
      // The two scanners that open a browser run one after the other, so a
      // small server (Render's free plan has 512 MB) never runs two at once.
      const browserScanners = new Set([lighthouseScanner, browserReviewScanner]);
      let browserQueue: Promise<unknown> = Promise.resolve();
      const scannerResults = await Promise.allSettled(
        scanners.map((scanner) => {
          if (!browserScanners.has(scanner)) {
            return scanner.run(scannerContext);
          }

          const run = browserQueue.then(() => scanner.run(scannerContext));
          browserQueue = run.catch(() => undefined);
          return run;
        }),
      );
      const findings = scannerResults.flatMap((result, index) => {
        if (result.status === "fulfilled") {
          return result.value;
        }

        const scannerName = scanners[index].name;
        const failure = getScanFailurePresentation(result.reason);

        console.error(
          "Scanner adapter failed.",
          getScanFailureLogContext(result.reason, {
            scanId,
            scannedUrlId: scannedUrl.id,
            scanner: scannerName,
            url: scannedUrl.normalizedUrl,
          }),
        );

        return [
          {
            category: "TECHNICAL",
            severity: "MEDIUM",
            title: `${scannerName} did not complete`,
            description: `${failure.message} Details: ${redactSecrets(failure.technicalMessage).slice(0, 300)}`,
            impact: failure.impact,
            recommendation: failure.recommendation,
            evidence: {
              errorKind: failure.kind,
              errorCode: failure.code,
              counts: [{ label: "Failed scanner checks", value: 1 }],
            },
            source: scannerName,
          } satisfies ScannerFinding,
        ];
      });

      const normalizedFindings =
        findings.length > 0
          ? findings
          : [
              {
                category: "OTHER",
                severity: "INFO",
                title: "Baseline scan completed",
                description:
                  "The first technical pass completed without finding a baseline issue.",
                impact:
                  "This only means the starter checks passed. ADA, speed, and deeper SEO scans still need to be wired.",
                recommendation:
                  "Continue with accessibility, speed, and SEO provider checks.",
                source: "technical-baseline",
              } satisfies ScannerFinding,
            ];

      findingCount += normalizedFindings.length;

      await prisma.finding.createMany({
        data: normalizedFindings.map((finding, index) => ({
          scanId,
          scannedUrlId: scannedUrl.id,
          category: normalizeFindingCategory(finding.category),
          severity: normalizeFindingSeverity(finding.severity),
          title: finding.title,
          description: clipText(finding.description) ?? "",
          impact: clipText(finding.impact),
          recommendation: clipText(finding.recommendation),
          evidence: compactEvidence(finding.evidence) as Prisma.InputJsonValue | undefined,
          source: finding.source,
          sortOrder: finding.sortOrder ?? index,
        })),
      });

      await prisma.scannedUrl.update({
        where: { id: scannedUrl.id },
        data: {
          status: "COMPLETED",
          finishedAt: new Date(),
        },
      });
    } catch (error) {
      failedUrlCount += 1;

      const failure = getScanFailurePresentation(error);

      console.error(
        "Scan URL failed.",
        getScanFailureLogContext(error, {
          scanId,
          scannedUrlId: scannedUrl.id,
          url: scannedUrl.normalizedUrl,
        }),
      );

      await prisma.finding.create({
        data: {
          scanId,
          scannedUrlId: scannedUrl.id,
          category: "TECHNICAL",
          severity: "HIGH",
          title: "Scan failed",
          description: failure.message,
          impact: failure.impact,
          recommendation: failure.recommendation,
          evidence: {
            errorKind: failure.kind,
            errorCode: failure.code,
            counts: [{ label: "Failed URLs", value: 1 }],
          },
          source: "technical-baseline",
        },
      });

      await prisma.scannedUrl.update({
        where: { id: scannedUrl.id },
        data: {
          status: "FAILED",
          error: failure.message,
          finishedAt: new Date(),
        },
      });
    }
  }

  const finalStatus = failedUrlCount === scan.urls.length ? "FAILED" : "COMPLETED";

  await archiveScanFindings(scanId).catch((error) => {
    console.error("Findings could not be packed; keeping them as rows.", error);
  });

  // Show the report as soon as the checks are done; the written review is
  // drafted afterwards and appears on the page when it's ready.
  const finished = await prisma.scan.update({
    where: { id: scanId },
    data: {
      status: finalStatus,
      finishedAt: new Date(),
      summary: {
        processedUrlCount: scan.urls.length,
        failedUrlCount,
        findingCount,
      },
    },
  });

  if (finalStatus === "COMPLETED") {
    await generateMaintenanceReview(scanId).catch((error) => {
      console.error("Maintenance review could not be generated.", error);
    });
  }

  return finished;
}

export function processScanInBackground(scanId: string) {
  void processScan(scanId).catch(async (error) => {
    const failure = getScanFailurePresentation(error);

    console.error(
      "Scan failed before URL processing completed.",
      getScanFailureLogContext(error, { scanId }),
    );
    console.error(error);

    await prisma.scan
      .update({
        where: { id: scanId },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          summary: {
            failedUrlCount: 1,
            error: failure.message,
          },
        },
      })
      .catch(() => undefined);
  });
}

function normalizeFindingCategory(category: string) {
  const categories = Object.values(FindingCategory);

  return categories.includes(category as (typeof categories)[number])
    ? (category as (typeof categories)[number])
    : FindingCategory.TECHNICAL;
}

function normalizeFindingSeverity(severity: string) {
  const severities = Object.values(FindingSeverity);

  return severities.includes(severity as (typeof severities)[number])
    ? (severity as (typeof severities)[number])
    : FindingSeverity.INFO;
}

// Error text is shown in the report, so strip any API key that might be in it.
function redactSecrets(text: string) {
  return ["GTMETRIX_API_KEY", "WAVE_API_KEY", "PAGESPEED_API_KEY", "SEARCH_ATLAS_API_KEY", "ANTHROPIC_API_KEY"]
    .map((name) => process.env[name])
    .filter((value): value is string => Boolean(value && value.length > 6))
    .reduce((result, secret) => result.split(secret).join("[key]"), text);
}
