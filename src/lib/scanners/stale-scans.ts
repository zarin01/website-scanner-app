import { prisma } from "@/lib/db/prisma";

// Without Redis, scans run inside the web server. If the server restarts mid
// scan (a deploy, or running out of memory), that scan would show "running"
// forever. Anything still running well past the longest normal scan is marked
// failed so the page shows what happened instead of loading forever.
const STALE_AFTER_MINUTES = 15;

export async function failStaleScans() {
  if (process.env.REDIS_URL) {
    return;
  }

  const cutoff = new Date(Date.now() - STALE_AFTER_MINUTES * 60 * 1000);
  const stale = await prisma.scan.findMany({
    where: {
      status: { in: ["QUEUED", "RUNNING"] },
      OR: [{ startedAt: { lt: cutoff } }, { startedAt: null, createdAt: { lt: cutoff } }],
    },
    select: { id: true },
  });

  if (stale.length === 0) {
    return;
  }

  const ids = stale.map((scan) => scan.id);
  const message = "The server restarted while this review was running. Run the review again.";

  await prisma.$transaction([
    prisma.scannedUrl.updateMany({
      where: { scanId: { in: ids }, status: { in: ["QUEUED", "RUNNING"] } },
      data: { status: "FAILED", error: message, finishedAt: new Date() },
    }),
    prisma.scan.updateMany({
      where: { id: { in: ids } },
      data: { status: "FAILED", finishedAt: new Date() },
    }),
  ]);
}
