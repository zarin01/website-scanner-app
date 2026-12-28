import { chromium, type Browser } from "playwright";

// Chromium is by far the biggest memory user. On small servers (Render's 512 MB
// plans) two copies at once crash the app, so every browser task (accessibility
// check, screenshots, PDF) waits its turn and runs alone with lean settings.
const LEAN_ARGS = [
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-extensions",
  "--disable-background-networking",
  "--disable-default-apps",
  "--disable-sync",
  "--mute-audio",
  "--no-first-run",
  "--renderer-process-limit=1",
  "--js-flags=--max-old-space-size=192",
];

const globalForBrowser = globalThis as unknown as { browserQueue?: Promise<unknown> };

export function withBrowser<T>(task: (browser: Browser) => Promise<T>): Promise<T> {
  const previous = globalForBrowser.browserQueue ?? Promise.resolve();
  const run = previous.then(async () => {
    const browser = await chromium.launch({ args: LEAN_ARGS });

    try {
      return await task(browser);
    } finally {
      await browser.close().catch(() => undefined);
    }
  });

  globalForBrowser.browserQueue = run.catch(() => undefined);
  return run;
}

// Video and audio never matter for a review and can use a lot of memory.
export const SKIP_MEDIA = (route: import("playwright").Route) =>
  route.request().resourceType() === "media" ? route.abort() : route.continue();
