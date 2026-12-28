"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCopy, Download, RefreshCw, Trash2 } from "lucide-react";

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

  async function deleteReview() {
    if (!window.confirm("Delete this review? This can't be undone.")) {
      return;
    }

    setBusy(true);
    const response = await fetch(`/api/scans/${scanId}`, { method: "DELETE" });

    if (response.ok) {
      router.push("/");
      return;
    }

    setBusy(false);
    setStatus("The review could not be deleted.");
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={regenerate}
        disabled={busy}
        className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#F35A5D] px-3 text-sm font-semibold text-white transition hover:bg-[#c2393c] disabled:opacity-60"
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
      <a
        href={`/api/scans/${scanId}/reports/pdf`}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 bg-slate-800/40 px-3 text-sm font-semibold text-white transition hover:bg-slate-700/60"
      >
        <Download className="h-4 w-4" />
        Download PDF
      </a>
      <button
        type="button"
        onClick={deleteReview}
        disabled={busy}
        title="Delete review"
        aria-label="Delete review"
        className="inline-flex h-9 items-center rounded-lg border border-white/10 bg-slate-800/40 px-2.5 text-white/70 transition hover:border-[#F35A5D] hover:text-[#F35A5D] disabled:opacity-60"
      >
        <Trash2 className="h-4 w-4" />
      </button>
      {status ? <span className="text-xs text-slate-400">{status}</span> : null}
    </div>
  );
}
