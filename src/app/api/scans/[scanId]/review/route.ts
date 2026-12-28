import { prisma } from "@/lib/db/prisma";
import { withFindings } from "@/lib/storage/finding-archive";
import {
  buildManualPrompt,
  generateMaintenanceReview,
  getMaintenanceReview,
} from "@/lib/reports/maintenance-review";

export const runtime = "nodejs";
export const maxDuration = 300;

type Params = { params: Promise<{ scanId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const { scanId } = await params;
  const scan = withFindings(await prisma.scan.findUnique({
    where: { id: scanId },
    include: { urls: { orderBy: { createdAt: "asc" } }, findings: true },
  }));

  if (!scan) {
    return Response.json({ error: "Scan not found." }, { status: 404 });
  }

  return Response.json({
    review: await getMaintenanceReview(scanId),
    prompt: buildManualPrompt(scan),
  });
}

export async function POST(_request: Request, { params }: Params) {
  const { scanId } = await params;

  try {
    const report = await generateMaintenanceReview(scanId);
    return Response.json({ review: report.content });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Could not generate the review." }, { status: 500 });
  }
}
