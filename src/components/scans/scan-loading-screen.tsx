"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, Loader2 } from "lucide-react";

type Phase = "starting" | "checking" | "writing";

type ScanLoadingScreenProps = {
  website?: string;
  phase: Phase;
  startedAt?: string;
  urlsDone?: number;
  urlsTotal?: number;
};

const steps: { phase: Phase; label: string; detail: string }[] = [
  { phase: "starting", label: "Starting the review", detail: "Saving the site and opening a browser" },
  {
    phase: "checking",
    label: "Checking the website",
    detail: "Speed, ADA / WCAG, SEO, forms, security, and desktop + mobile screenshots",
  },
  { phase: "writing", label: "Writing the maintenance review", detail: "Turning the results into the report and PDF" },
];

const phaseOrder: Phase[] = ["starting", "checking", "writing"];

export function ScanLoadingScreen({
  website,
  phase,
  startedAt,
  urlsDone = 0,
  urlsTotal = 0,
}: ScanLoadingScreenProps) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());

  // Re-fetch the scan from the server every few seconds; the full report
  // replaces this screen as soon as the scan finishes.
  useEffect(() => {
    const refresh = setInterval(() => router.refresh(), 4000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(refresh);
      clearInterval(tick);
    };
  }, [router]);

  const elapsedSeconds = startedAt ? Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000)) : 0;
  const elapsed = `${Math.floor(elapsedSeconds / 60)}:${String(elapsedSeconds % 60).padStart(2, "0")}`;
  const currentIndex = phaseOrder.indexOf(phase);

  return (
    <main className="flex min-h-screen flex-col bg-[linear-gradient(135deg,#304051_0%,#2b4a62_55%,#235873_100%)] text-white">
      <div className="mx-auto w-full max-w-6xl px-6 py-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-white/60 transition hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          New review
        </Link>
      </div>

      <div className="flex flex-1 items-center justify-center px-6 pb-20">
        <div role="status" aria-live="polite" className="w-full max-w-lg text-center">
          <div className="relative mx-auto h-20 w-20">
            <div className="absolute inset-0 rounded-full border-4 border-white/10" />
            <div className="absolute inset-0 animate-spin rounded-full border-4 border-transparent border-t-[#F35A5D]" />
          </div>

          <h1 className="mt-8 font-heading text-3xl font-bold sm:text-4xl">
            Reviewing <span className="text-[#F35A5D]">{website ?? "the website"}</span>
          </h1>
          <p className="mt-3 text-white/70">
            This usually takes 1 to 3 minutes. The report opens here on its own when it&apos;s ready.
          </p>

          <ol className="mt-10 space-y-3 text-left">
            {steps.map((step, index) => {
              const done = index < currentIndex;
              const active = index === currentIndex;

              return (
                <li
                  key={step.phase}
                  className={`flex items-start gap-3 rounded-xl border px-4 py-3 transition ${
                    active ? "border-[#F35A5D]/50 bg-white/10" : "border-white/10 bg-white/5"
                  } ${!done && !active ? "opacity-50" : ""}`}
                >
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      done ? "bg-[#DCECEB] text-[#235873]" : active ? "bg-[#F35A5D] text-white" : "bg-white/10 text-white/60"
                    }`}
                  >
                    {done ? (
                      <Check className="h-4 w-4" />
                    ) : active ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <span className="text-xs font-semibold">{index + 1}</span>
                    )}
                  </span>
                  <div>
                    <div className="font-semibold">
                      {step.label}
                      {active && step.phase === "checking" && urlsTotal > 1
                        ? ` (${urlsDone} of ${urlsTotal} pages)`
                        : ""}
                    </div>
                    <div className="text-sm text-white/60">{step.detail}</div>
                  </div>
                </li>
              );
            })}
          </ol>

          {startedAt ? <p className="mt-6 text-sm text-white/50">Elapsed {elapsed}</p> : null}
        </div>
      </div>
    </main>
  );
}
