import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Team password for the whole app. When APP_PASSWORD is set, every page and
// API route asks for it (the browser shows a sign-in box once and remembers
// it), so strangers can't run scans that use up paid API credits.
// Leave APP_PASSWORD empty for local development.
export function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;

  if (!password) {
    return NextResponse.next();
  }

  const username = process.env.APP_USERNAME || "steck";
  const header = request.headers.get("authorization") ?? "";

  if (header.startsWith("Basic ")) {
    const [givenUser, ...rest] = atob(header.slice(6)).split(":");

    if (safeEqual(givenUser, username) && safeEqual(rest.join(":"), password)) {
      return NextResponse.next();
    }
  }

  return new NextResponse("Sign in to use the website review tool.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Website Scanner", charset="UTF-8"' },
  });
}

function safeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;

  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }

  return diff === 0;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
