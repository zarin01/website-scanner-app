import { z } from "zod";
import { deleteScansOlderThan } from "@/lib/storage/delete-scans";

export const runtime = "nodejs";

const schema = z.object({ olderThanDays: z.number().int().min(1).max(3650) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return Response.json({ error: "Pick how many days of reviews to keep." }, { status: 400 });
  }

  const deleted = await deleteScansOlderThan(parsed.data.olderThanDays);

  return Response.json({ deleted });
}
