"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, ChevronDown, Loader2 } from "lucide-react";

type ScanResponse = {
  scan?: { id: string };
  error?: string;
  setupRequired?: boolean;
};

export function ScanLauncher() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [extraUrls, setExtraUrls] = useState("");
  const [clientName, setClientName] = useState("");
  const [includeSubpages, setIncludeSubpages] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitScan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/scans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          urls: [url, extraUrls].filter(Boolean).join("\n"),
          clientName: clientName || undefined,
          projectName: clientName ? `${clientName} maintenance review` : undefined,
          includeSubpages,
        }),
      });
      const result = (await response.json()) as ScanResponse;

      if (result.scan?.id) {
        router.push(`/scans/${result.scan.id}`);
        return;
      }

      setError(
        result.setupRequired
          ? "The app can't reach its database right now, so the review can't start."
          : (result.error ?? "The review could not be started."),
      );
    } catch {
      setError("The review could not be started.");
    }

    setIsSubmitting(false);
  }

  return (
    <form onSubmit={submitScan} aria-busy={isSubmitting} className="w-full max-w-2xl">
      <label htmlFor="url" className="sr-only">
        Website address
      </label>
      <div className="flex flex-col gap-2 rounded-xl bg-white p-2 shadow-2xl shadow-black/25 sm:flex-row">
        <input
          id="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="clientwebsite.com"
          disabled={isSubmitting}
          autoFocus
          required
          className="h-12 min-w-0 flex-1 rounded-lg px-4 text-base text-[#1f2b38] outline-none placeholder:text-slate-400 disabled:cursor-wait"
        />
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[#F35A5D] px-6 text-sm font-semibold uppercase tracking-wider text-white transition hover:bg-[#c2393c] disabled:cursor-wait disabled:opacity-70"
        >
          {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {isSubmitting ? "Starting" : "Run review"}
          {isSubmitting ? null : <ArrowRight className="h-4 w-4" />}
        </button>
      </div>

      <button
        type="button"
        onClick={() => setShowOptions((value) => !value)}
        className="mt-3 inline-flex items-center gap-1 text-sm text-white/70 transition hover:text-white"
      >
        More options
        <ChevronDown className={`h-4 w-4 transition ${showOptions ? "rotate-180" : ""}`} />
      </button>

      {showOptions ? (
        <div className="mt-3 grid gap-3 rounded-xl border border-white/15 bg-white/5 p-4 text-sm text-white/80">
          <label className="grid gap-1">
            Client name
            <input
              value={clientName}
              onChange={(event) => setClientName(event.target.value)}
              placeholder="Optional"
              className="h-10 rounded-lg border border-white/15 bg-[#1f2b38] px-3 text-white outline-none placeholder:text-white/35 focus:border-[#F35A5D]"
            />
          </label>
          <label className="grid gap-1">
            More pages or sites (one per line)
            <textarea
              value={extraUrls}
              onChange={(event) => setExtraUrls(event.target.value)}
              placeholder={"clientwebsite.com/contact\nanothersite.com"}
              className="min-h-20 rounded-lg border border-white/15 bg-[#1f2b38] px-3 py-2 text-white outline-none placeholder:text-white/35 focus:border-[#F35A5D]"
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeSubpages}
              onChange={(event) => setIncludeSubpages(event.target.checked)}
              className="h-4 w-4 accent-[#F35A5D]"
            />
            Also scan subpages
          </label>
        </div>
      ) : null}

      {isSubmitting ? (
        <p role="status" className="mt-3 text-sm text-white/80">
          Starting the review. The report page opens next and fills in over about a minute.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 rounded-lg border-l-4 border-[#F35A5D] bg-white/10 px-3 py-2 text-sm text-white">
          {error}
        </p>
      ) : null}
    </form>
  );
}
