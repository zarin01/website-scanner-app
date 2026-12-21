import { readScreenshot } from "@/lib/storage/screenshots";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ scanId: string; file: string }> },
) {
  const { scanId, file } = await params;
  const data = await readScreenshot(`${scanId}/${file}`).catch(() => null);

  if (!data) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(new Uint8Array(data), {
    headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=3600" },
  });
}
