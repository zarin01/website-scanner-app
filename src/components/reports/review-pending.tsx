"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Shown while the written review is still being drafted after the checks
// finish. Refreshes the page until the review appears.
export function ReviewPending() {
  const router = useRouter();

  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(timer);
  }, [router]);

  return (
    <div className="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-5 text-slate-600">
      <Loader2 className="h-5 w-5 animate-spin text-[#F35A5D]" aria-hidden />
      <span>Writing the review. The tool results below are ready to read now.</span>
    </div>
  );
}
