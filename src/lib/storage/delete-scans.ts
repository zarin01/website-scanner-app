import { prisma } from "@/lib/db/prisma";
import { deleteScanScreenshots } from "@/lib/storage/screenshots";

// Deleting a scan removes its findings, pages, and reports (cascade) plus its
// screenshot files.
export async function deleteScans(scanIds: string[]) {
  if (scanIds.length === 0) {
    return 0;
  }

  const result = await prisma.scan.deleteMany({ where: { id: { in: scanIds } } });
  await Promise.all(scanIds.map((id) => deleteScanScreenshots(id).catch(() => undefined)));

  return result.count;
}

export async function deleteScansOlderThan(days: number) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const old = await prisma.scan.findMany({
    where: { createdAt: { lt: cutoff }, status: { notIn: ["QUEUED", "RUNNING"] } },
    select: { id: true },
  });

  return deleteScans(old.map((scan) => scan.id));
}

// Optional automatic cleanup: set REVIEW_RETENTION_DAYS to delete reviews
// older than that many days whenever a new review starts.
export async function applyRetentionPolicy() {
  const days = Number(process.env.REVIEW_RETENTION_DAYS);

  if (Number.isFinite(days) && days > 0) {
    await deleteScansOlderThan(days);
  }
}
