"use client";

/** Recruiter: every consented interview with its integrity risk, for human review. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ShieldCheck } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import { LiveDot, ReviewText, RiskBadge } from "@/components/recruiter/Badges";
import { useAuth } from "@/hooks/useAuth";
import { recruiterApi, ReviewSummary } from "@/lib/api";

const BANDS = ["", "Low", "Moderate", "High", "Critical"];
const STATUSES = [
  ["", "Any review status"],
  ["pending", "Needs review"],
  ["flagged", "Flagged"],
  ["cleared", "Cleared"],
];

export default function RecruiterHome() {
  const user = useAuth();
  const [items, setItems] = useState<ReviewSummary[] | null>(null);
  const [error, setError] = useState("");
  const [band, setBand] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = () =>
      recruiterApi
        .list({ band, review_status: status })
        .then((d) => alive && (setItems(d), setError("")))
        .catch((err) => alive && setError(err instanceof Error ? err.message : "Could not load interviews."));
    load();
    const t = setInterval(load, 5000); // live status of running interviews
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [user, band, status]);

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        <p className="flex items-center gap-2 caption-4 text-accent">
          <ShieldCheck size={16} /> Recruiter
        </p>
        <h1 className="heading-5 mt-2">Integrity review</h1>
        <p className="mt-2 max-w-2xl body-6 text-muted">
          Risk scores combine monitoring signals by severity, confidence, duration, repetition and agreement between
          sources. They show where to look, not who cheated. Every decision is yours.
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          <select aria-label="Risk band" value={band} onChange={(e) => setBand(e.target.value)} className="rounded-xl border border-line bg-surface-2 px-3 py-2 body-6 focus:border-accent focus:outline-none">
            {BANDS.map((b) => <option key={b} value={b}>{b || "Any risk band"}</option>)}
          </select>
          <select aria-label="Review status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-xl border border-line bg-surface-2 px-3 py-2 body-6 focus:border-accent focus:outline-none">
            {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>

        {error && <p className="mt-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 body-6 text-danger">{error}</p>}

        {!items && !error && (
          <div className="mt-4 flex flex-col gap-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-16" />)}</div>
        )}

        {items && items.length === 0 && (
          <div className="card mt-4 p-8 text-center">
            <p className="title-3">No interviews match</p>
            <p className="mt-1 body-6 text-muted">Interviews appear here once a candidate gives consent in the lobby.</p>
          </div>
        )}

        {items && items.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2">
            {items.map((i) => (
              <li key={i.interview_id}>
                <Link
                  href={`/recruiter/${i.interview_id}`}
                  className="card flex flex-wrap items-center gap-4 p-4 transition duration-300 ease-out hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate title-3">{i.candidate.name}</p>
                    <p className="truncate caption-5 text-muted">
                      #{i.interview_id} · {i.topic} · {i.difficulty} · {new Date(i.created_at).toLocaleString()}
                      {i.monitoring_mode === "accommodated" && " · Accessible mode"}
                    </p>
                  </div>
                  <LiveDot online={i.live.online} />
                  <RiskBadge band={i.risk.band} score={i.risk.score} />
                  <span className="w-24 caption-4 text-muted">{i.open_events} open events</span>
                  <span className="w-24"><ReviewText status={i.review_status} /></span>
                  <span className="w-16 text-right title-4 tabular-nums">{i.total_score ?? "–"}</span>
                  <ArrowRight size={16} className="text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
