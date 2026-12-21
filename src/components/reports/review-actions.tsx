"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCopy, RefreshCw } from "lucide-react";

export function ReviewActions({ scanId }: { scanId: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function copyPrompt() {
    setStatus("Copying…");
    const response = await fetch(`/api/scans/${scanId}/review`);
    const data = (await response.json()) as { prompt?: string };

    if (!data.prompt) {
      setStatus("Could not build the prompt.");
      return;
    }

    await navigator.clipboard.writeText(data.prompt);
    setStatus("Prompt and scan data copied. Paste it into Claude or ChatGPT.");
  }

  async function regenerate() {
    setBusy(true);
    setStatus("Writing the review. This can take a minute…");
    const response = await fetch(`/api/scans/${scanId}/review`, { method: "POST" });
    setBusy(false);
    setStatus(response.ok ? "Review updated." : "The review could not be generated.");
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={regenerate}
        disabled={busy}
        className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-300 px-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-200 disabled:opacity-60"
      >
        <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
        Regenerate review
      </button>
      <button
        type="button"
        onClick={copyPrompt}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 bg-slate-800/40 px-3 text-sm font-semibold text-white transition hover:bg-slate-700/60"
      >
        <ClipboardCopy className="h-4 w-4" />
        Copy AI prompt
      </button>
      {status ? <span className="text-xs text-slate-400">{status}</span> : null}
    </div>
  );
}
