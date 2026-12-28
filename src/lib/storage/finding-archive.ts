import type { Finding, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";

// A finished scan's findings are packed into Scan.archivedFindings (one
// compressed JSON value) and the per-finding rows are deleted. That stores a
// report in roughly a third of the space. Pages read findings through
// withFindings(), which unpacks them so nothing else has to change.

type PackedFinding = Pick<
  Finding,
  "scannedUrlId" | "category" | "severity" | "title" | "description" | "impact" | "recommendation" | "evidence" | "source" | "sortOrder"
>;

const categoryOrder: Finding["category"][] = [
  "WEBSITE_UPDATES",
  "FUNCTIONALITY",
  "AI_OPPORTUNITIES",
  "ADA",
  "SPEED",
  "SEO",
  "SECURITY",
  "TECHNICAL",
  "OTHER",
];
const severityOrder: Finding["severity"][] = ["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"];

export async function archiveScanFindings(scanId: string) {
  await prisma.$transaction(async (tx) => {
    const findings = await tx.finding.findMany({ where: { scanId }, orderBy: { sortOrder: "asc" } });

    if (findings.length === 0) {
      return;
    }

    const packed: PackedFinding[] = findings.map((finding) => ({
      scannedUrlId: finding.scannedUrlId,
      category: finding.category,
      severity: finding.severity,
      title: finding.title,
      description: finding.description,
      impact: finding.impact,
      recommendation: finding.recommendation,
      evidence: finding.evidence,
      source: finding.source,
      sortOrder: finding.sortOrder,
    }));

    await tx.scan.update({
      where: { id: scanId },
      data: { archivedFindings: packed as unknown as Prisma.InputJsonValue },
    });
    await tx.finding.deleteMany({ where: { scanId } });
  });
}

type ScanWithFindings = {
  id: string;
  createdAt: Date;
  finishedAt: Date | null;
  archivedFindings: Prisma.JsonValue | null;
  findings: Finding[];
};

export function withFindings<T extends ScanWithFindings>(scan: T): T;
export function withFindings<T extends ScanWithFindings>(scan: T | null): T | null;
export function withFindings<T extends ScanWithFindings>(scan: T | null): T | null {
  if (!scan || scan.findings.length > 0 || !Array.isArray(scan.archivedFindings)) {
    return scan;
  }

  const createdAt = scan.finishedAt ?? scan.createdAt;
  const findings = (scan.archivedFindings as unknown as PackedFinding[]).map(
    (finding, index): Finding => ({
      ...finding,
      impact: finding.impact ?? null,
      recommendation: finding.recommendation ?? null,
      evidence: finding.evidence ?? null,
      scannedUrlId: finding.scannedUrlId ?? null,
      id: `${scan.id}-${index}`,
      scanId: scan.id,
      createdAt,
    }),
  );

  findings.sort(
    (a, b) =>
      categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category) ||
      severityOrder.indexOf(b.severity) - severityOrder.indexOf(a.severity) ||
      a.sortOrder - b.sortOrder,
  );

  return { ...scan, findings };
}
