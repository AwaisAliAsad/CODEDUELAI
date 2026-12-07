"use client";

/**
 * Recruiter review of one interview: live monitoring status, risk breakdown,
 * the event timeline with evidence, and the review actions.
 * Nothing here decides an outcome automatically.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, DownloadSimple, MagnifyingGlass, ArrowCounterClockwise, XCircle } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import { Button } from "@/components/ui/Button";
import { LiveDot, ReviewText, RiskBadge, SeverityText } from "@/components/recruiter/Badges";
import { useAuth } from "@/hooks/useAuth";
import { FinalReview, recruiterApi, ReviewDetail, ReviewEvent } from "@/lib/api";

const CATEGORY_LABEL: Record<string, string> = {
  visual: "Camera",
  audio: "Audio",
  browser: "Browser",
  identity: "Identity",
  answer: "Answers",
  technical: "Technical",
};

export default function RecruiterReview() {
  const { id } = useParams<{ id: string }>();
  const user = useAuth();
  const [data, setData] = useState<ReviewDetail | null>(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState("");
  const [notesDirty, setNotesDirty] = useState(false);
  const [saved, setSaved] = useState("");

  const inFlight = useRef(false);
  const load = useCallback(() => {
    if (inFlight.current) return; // a slow response must not pile up polls
    inFlight.current = true;
    recruiterApi
      .detail(id)
      .then((d) => {
        setData(d);
        setError("");
        if (!notesDirty) setNotes(d.review_notes ?? "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load this interview."))
      .finally(() => (inFlight.current = false));
  }, [id, notesDirty]);

  useEffect(() => {
    if (!user) return;
    load();
    const t = setInterval(load, 3000); // live status while the interview runs
    return () => clearInterval(t);
  }, [user, load]);

  async function decide(status: FinalReview) {
    try {
      await recruiterApi.reviewSession(id, status, notes);
      setNotesDirty(false);
      setSaved(status === "pending" ? "Notes saved." : `Interview marked ${status}.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the review.");
    }
  }

  if (error && !data) {
    return (
      <>
        <AppHeader user={user} />
        <main id="main" className="mx-auto max-w-6xl px-4 py-8">
          <p className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 body-6 text-danger">{error}</p>
          <Link href="/recruiter" className="mt-4 inline-flex items-center gap-2 body-5 text-accent">
            <ArrowLeft size={16} /> Back to all interviews
          </Link>
        </main>
      </>
    );
  }

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        <Link href="/recruiter" className="inline-flex items-center gap-2 caption-1 text-muted hover:text-white">
          <ArrowLeft size={16} /> All interviews
        </Link>

        {!data ? (
          <div className="mt-4 grid gap-4 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-40" />)}</div>
        ) : (
          <>
            <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="heading-5">{data.candidate.name}</h1>
                <p className="mt-1 caption-2 text-muted">
                  Interview #{data.interview_id} · {data.topic} · {data.difficulty} · {data.status.replace("_", " ")}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => recruiterApi.export(id, "json")}>
                  <DownloadSimple size={16} /> JSON
                </Button>
                <Button variant="secondary" size="sm" onClick={() => recruiterApi.export(id, "csv")}>
                  <DownloadSimple size={16} /> CSV
                </Button>
              </div>
            </header>

            {error && <p className="mt-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 caption-2 text-danger">{error}</p>}

            <div className="mt-6 grid gap-4 lg:grid-cols-3">
              <RiskCard data={data} />
              <LiveCard data={data} />
              <ConsentScoreCard data={data} />
            </div>

            <section className="mt-6" aria-labelledby="timeline">
              <h2 id="timeline" className="heading-6">Event timeline</h2>
              <p className="mt-1 caption-2 text-muted">
                Dismiss false alarms with a reason. Dismissed events no longer count toward the risk score or the
                candidate&apos;s deductions.
              </p>
              {data.events.length === 0 ? (
                <div className="card mt-4 p-8 text-center">
                  <p className="title-3">No events recorded</p>
                  <p className="mt-1 body-6 text-muted">Monitoring found nothing to review in this interview.</p>
                </div>
              ) : (
                <ol className="mt-4 flex flex-col gap-2">
                  {data.events.map((e) => (
                    <EventRow key={e.event_id} event={e} onChanged={load} />
                  ))}
                </ol>
              )}
            </section>

            <section className="card mt-6 p-4" aria-labelledby="decision">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="decision" className="title-3">Your review</h2>
                <ReviewText status={data.review_status} />
              </div>
              <label htmlFor="notes" className="sr-only">Review notes</label>
              <textarea
                id="notes"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  setNotesDirty(true);
                  setSaved("");
                }}
                rows={3}
                maxLength={4000}
                placeholder="Notes for the hiring team. Stored encrypted."
                className="mt-2 w-full resize-none rounded-xl border border-line bg-surface-2 px-3 py-2 body-6 placeholder:text-faint focus:border-accent focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => decide("cleared")}>Clear interview</Button>
                <Button size="sm" variant="danger" onClick={() => decide("flagged")}>Flag for follow up</Button>
                <Button size="sm" variant="secondary" onClick={() => decide("pending")}>Save notes only</Button>
                {saved && <span role="status" className="caption-2 text-accent">{saved}</span>}
              </div>
            </section>
          </>
        )}
      </main>
    </>
  );
}

function RiskCard({ data }: { data: ReviewDetail }) {
  const r = data.risk_detail;
  const categories = Object.entries(r.categories).filter(([, v]) => v.events > 0);
  return (
    <section className="card p-4" aria-label="Risk score">
      <div className="flex items-center justify-between">
        <p className="title-4">Integrity risk</p>
        <RiskBadge band={r.band} />
      </div>
      <p className="mt-2 heading-4 tabular-nums">
        {Math.round(r.score)}
        <span className="body-6 text-muted"> / 100</span>
      </p>
      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
        <span className="h-full origin-left rounded-full bg-white transition-transform duration-500" style={{ width: "100%", transform: `scaleX(${r.score / 100})` }} />
      </div>
      <p className="mt-2 caption-5 text-muted">
        Evidence confidence {Math.round(r.evidence_confidence * 100)}%
        {r.correlation_multiplier > 1 && ` · ${r.active_categories.length} sources agree (×${r.correlation_multiplier})`}
        {r.capped_by && ` · limited: ${r.capped_by}`}
      </p>
      {categories.length > 0 && (
        <ul className="mt-4 flex flex-col gap-1">
          {categories.map(([k, v]) => (
            <li key={k} className="flex justify-between caption-2">
              <span className="text-muted">{CATEGORY_LABEL[k] ?? k} · {v.events} event{v.events === 1 ? "" : "s"}</span>
              <span className="tabular-nums">{v.points.toFixed(1)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LiveCard({ data }: { data: ReviewDetail }) {
  const l = data.live;
  const rows: [string, string][] = l.camera
    ? [
        ["Camera", l.camera],
        ["Faces in view", String(l.face_count ?? 0)],
        ["Looking at screen", l.looking_at_screen ? "Yes" : "No"],
        ["Microphone", l.microphone ?? "off"],
        ["Speech", l.speech ?? "unknown"],
        ["Tab visible and focused", l.visible && l.focused ? "Yes" : "No"],
        ["Full screen", l.fullscreen ? "Yes" : "No"],
        ["Identity", l.identity ?? "off"],
        ["Live behaviour score", String(l.behaviour_score ?? 0)],
      ]
    : [];
  return (
    <section className="card p-4" aria-label="Live status">
      <div className="flex items-center justify-between">
        <p className="title-4">Live status</p>
        <LiveDot online={l.online} />
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 caption-2 text-muted">No status received yet. It appears once the interview starts.</p>
      ) : (
        <dl className="mt-2 flex flex-col gap-1">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between caption-2">
              <dt className="text-muted">{k}</dt>
              <dd className="capitalize">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!l.online && l.seconds_since_heartbeat !== null && (
        <p className="mt-2 caption-5 text-faint">Last update {Math.round(l.seconds_since_heartbeat)} s ago</p>
      )}
    </section>
  );
}

function ConsentScoreCard({ data }: { data: ReviewDetail }) {
  const c = data.consent;
  return (
    <section className="card p-4" aria-label="Consent and scores">
      <p className="title-4">Consent and scores</p>
      <dl className="mt-2 flex flex-col gap-1 caption-2">
        <Row k="Consent given" v={c.given_at ? new Date(c.given_at).toLocaleString() : "No"} />
        <Row k="Consent version" v={c.version ?? "–"} />
        <Row k="Mode" v={c.mode === "accommodated" ? "Accessible (no camera or mic)" : "Standard"} />
        {c.accommodation_reason && <Row k="Reason" v={c.accommodation_reason} />}
        <Row k="Liveness check" v={c.liveness} />
        <Row k="Total score" v={String(data.scores.total)} />
        <Row k="Behaviour / answers" v={`${data.scores.behaviour} / ${data.scores.answers}`} />
        <Row k="Integrity deduction" v={`${data.scores.deduction}`} />
      </dl>
    </section>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{k}</dt>
      <dd className="text-right capitalize">{v}</dd>
    </div>
  );
}

function EventRow({ event: e, onChanged }: { event: ReviewEvent; onChanged: () => void }) {
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function set(status: ReviewEvent["review_status"], note?: string) {
    setBusy(true);
    setError("");
    try {
      await recruiterApi.reviewEvent(e.event_id, status, note);
      setDismissing(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the event.");
    } finally {
      setBusy(false);
    }
  }

  const dismissed = e.review_status === "dismissed";
  const evidence = Object.entries(e.evidence ?? {});
  return (
    <li className={`card p-4 ${dismissed ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 title-4">
            {e.label}
            <SeverityText severity={e.severity} />
            {e.review_status === "investigate" && <span className="caption-3 text-warn">Investigating</span>}
            {dismissed && <span className="caption-3 text-muted">Dismissed</span>}
          </p>
          <p className="mt-1 caption-2 text-muted">{e.description}</p>
          <p className="mt-1 caption-5 text-faint">
            {new Date(e.timestamp).toLocaleTimeString()}
            {e.duration_ms > 0 && ` · ${(e.duration_ms / 1000).toFixed(1)} s`}
            {e.occurrences > 1 && ` · seen ${e.occurrences} times`}
            {` · confidence ${Math.round(e.confidence * 100)}%`}
            {e.penalty > 0 && ` · ${e.penalty} marks`}
            {` · ${e.evidence_ref}`}
          </p>
          {evidence.length > 0 && (
            <p className="mt-1 caption-5 text-muted">
              Evidence: {evidence.map(([k, v]) => `${k.replace(/_/g, " ")} ${String(v)}`).join(", ")}
            </p>
          )}
          {e.review_note && <p className="mt-1 caption-2 text-white">Note: {e.review_note}</p>}
        </div>
        {e.category !== "technical" && (
          <div className="flex gap-1">
            {e.review_status !== "investigate" && !dismissed && (
              <Button size="sm" variant="ghost" onClick={() => set("investigate")} disabled={busy}>
                <MagnifyingGlass size={16} /> Investigate
              </Button>
            )}
            {!dismissed && (
              <Button size="sm" variant="ghost" onClick={() => setDismissing(true)} disabled={busy}>
                <XCircle size={16} /> Dismiss
              </Button>
            )}
            {e.review_status !== "open" && (
              <Button size="sm" variant="ghost" onClick={() => set("open")} disabled={busy}>
                <ArrowCounterClockwise size={16} /> Reopen
              </Button>
            )}
          </div>
        )}
      </div>
      {dismissing && (
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            set("dismissed", reason.trim());
          }}
        >
          <label htmlFor={`reason-${e.event_id}`} className="sr-only">Reason for dismissing</label>
          <input
            id={`reason-${e.event_id}`}
            value={reason}
            onChange={(ev) => setReason(ev.target.value)}
            maxLength={1000}
            placeholder="Why is this a false alarm? For example: candidate explained the second voice was a TV"
            className="min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 py-2 body-6 placeholder:text-faint focus:border-accent focus:outline-none"
          />
          <Button size="sm" type="submit" disabled={!reason.trim() || busy}>Dismiss event</Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setDismissing(false)}>Cancel</Button>
        </form>
      )}
      {error && <p className="mt-2 caption-2 text-danger">{error}</p>}
    </li>
  );
}
