// One-off: pack findings of scans that finished before packing existed.
// Run with: npm run db:pack-reports
import { prisma } from "@/lib/db/prisma";
import { archiveScanFindings } from "@/lib/storage/finding-archive";

async function main() {
  const scans = await prisma.scan.findMany({
    where: { status: { in: ["COMPLETED", "FAILED", "CANCELLED"] }, findings: { some: {} } },
    select: { id: true },
  });

  for (const scan of scans) {
    await archiveScanFindings(scan.id);
  }

  console.log(`Packed ${scans.length} saved report(s).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
