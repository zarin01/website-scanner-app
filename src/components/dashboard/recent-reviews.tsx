"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

type ReviewRow = {
  id: string;
  website: string;
  client: string | null;
  date: string;
  status: string;
};

const statusLabels: Record<string, string> = {
  QUEUED: "Starting",
  RUNNING: "Running",
  COMPLETED: "Ready",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

const keepOptions = [30, 90, 180];

export function RecentReviews({ reviews, total }: { reviews: ReviewRow[]; total: number }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [keepDays, setKeepDays] = useState(90);
  const [message, setMessage] = useState<string | null>(null);

  async function deleteReview(review: ReviewRow) {
    if (!window.confirm(`Delete the review for ${review.website}? This can't be undone.`)) {
      return;
    }

    setBusyId(review.id);
    await fetch(`/api/scans/${review.id}`, { method: "DELETE" });
    setBusyId(null);
    router.refresh();
  }

  async function clearOld() {
    if (!window.confirm(`Delete every review older than ${keepDays} days? This can't be undone.`)) {
      return;
    }

    setBusyId("cleanup");
    const response = await fetch("/api/scans/cleanup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ olderThanDays: keepDays }),
    });
    const result = (await response.json().catch(() => ({}))) as { deleted?: number };
    setBusyId(null);
    setMessage(`Deleted ${result.deleted ?? 0} old review${result.deleted === 1 ? "" : "s"}.`);
    router.refresh();
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-heading text-2xl font-bold text-[#304051]">
          Recent reviews {total > 0 ? <span className="text-base font-normal text-slate-500">({total} saved)</span> : null}
        </h2>
        {total > 0 ? (
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <label htmlFor="keepDays">Delete reviews older than</label>
            <select
              id="keepDays"
              value={keepDays}
              onChange={(event) => setKeepDays(Number(event.target.value))}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2"
            >
              {keepOptions.map((days) => (
                <option key={days} value={days}>
                  {days} days
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={clearOld}
              disabled={busyId !== null}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 font-semibold text-[#c2393c] transition hover:border-[#F35A5D] disabled:opacity-60"
            >
              {busyId === "cleanup" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Clean up
            </button>
          </div>
        ) : null}
      </div>
      {message ? <p className="mt-2 text-sm text-slate-600">{message}</p> : null}

      {reviews.length > 0 ? (
        <ul className="mt-4 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {reviews.map((review) => (
            <li key={review.id} className="flex items-center gap-2 pr-3 transition hover:bg-[#DCECEB]/50">
              <Link href={`/scans/${review.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#304051]">{review.website}</div>
                  <div className="text-sm text-slate-500">
                    {review.client ? `${review.client} · ` : ""}
                    {review.date}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    review.status === "COMPLETED"
                      ? "bg-[#DCECEB] text-[#235873]"
                      : review.status === "FAILED"
                        ? "bg-red-100 text-[#c2393c]"
                        : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {statusLabels[review.status] ?? review.status}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => deleteReview(review)}
                disabled={busyId !== null}
                aria-label={`Delete review for ${review.website}`}
                title="Delete review"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-[#c2393c] disabled:opacity-50"
              >
                {busyId === review.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-slate-500">Your reviews will show up here.</p>
      )}
    </div>
  );
}
