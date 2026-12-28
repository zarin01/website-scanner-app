import { deleteScans } from "@/lib/storage/delete-scans";

export const runtime = "nodejs";

type Params = { params: Promise<{ scanId: string }> };

export async function DELETE(_request: Request, { params }: Params) {
  const { scanId } = await params;
  const deleted = await deleteScans([scanId]);

  if (deleted === 0) {
    return Response.json({ error: "Review not found." }, { status: 404 });
  }

  return Response.json({ deleted });
}
