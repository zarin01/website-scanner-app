import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

// Screenshots live on local disk. On a host without a persistent disk they
// disappear on redeploy, which only affects the pictures, not the findings.
const SCREENSHOT_ROOT = path.join(process.cwd(), ".data", "screenshots");

export type ScreenshotKind = "desktop" | "mobile";

export function getScreenshotKey(scanId: string, url: string, kind: ScreenshotKind) {
  return `${safeSegment(scanId)}/${slugifyUrl(url)}-${kind}.jpg`;
}

export async function saveScreenshot(key: string, data: Buffer) {
  const filePath = resolveKey(key);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, data);
}

export async function readScreenshot(key: string) {
  try {
    return await readFile(resolveKey(key));
  } catch {
    return null;
  }
}

export async function deleteScanScreenshots(scanId: string) {
  const folder = safeSegment(scanId);

  if (folder) {
    await rm(path.join(SCREENSHOT_ROOT, folder), { recursive: true, force: true });
  }
}

function resolveKey(key: string) {
  const [scanId, file] = key.split("/");

  if (!scanId || !file || key.split("/").length !== 2) {
    throw new Error("Invalid screenshot key.");
  }

  return path.join(SCREENSHOT_ROOT, safeSegment(scanId), safeSegment(file));
}

function safeSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, "").replace(/^\.+/, "");
}

function slugifyUrl(url: string) {
  return url
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
