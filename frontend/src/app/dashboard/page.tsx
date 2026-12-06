"use client";

/** Signed in home: start a new interview and see past sessions. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChatsCircle } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import { ButtonLink } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";
import { useAuth } from "@/hooks/useAuth";
import { interviewApi, Session } from "@/lib/api";

export default function Dashboard() {
  const user = useAuth();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    interviewApi.list().then(setSessions).catch((err) => setError(err.message));
  }, [user]);

  const done = (sessions || []).filter((s) => s.status === "completed" && s.total_score !== null);
  const avg = done.length ? done.reduce((a, s) => a + (s.total_score || 0), 0) / done.length : null;
  const best = done.length ? Math.max(...done.map((s) => s.total_score || 0)) : null;

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        {/* Welcome */}
        <section className="card flex flex-col items-center gap-6 p-6 sm:flex-row sm:p-8">
          <NovaAvatar size={120} />
          <div className="flex-1 text-center sm:text-left">
            <p className="caption-4 text-accent">Nova is ready</p>
            <h1 className="heading-5 mt-2">Welcome back{user ? `, ${user.full_name.split(" ")[0]}` : ""}</h1>
            <p className="mt-2 body-6 text-muted">Pick a subject and start a spoken mock interview. It takes about 12 minutes for three questions.</p>
          </div>
          <ButtonLink href="/setup" size="lg">
            Start an interview <ArrowRight size={18} />
          </ButtonLink>
        </section>

        {/* Stats */}
        <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Your stats">
          <StatCard label="Interviews completed" value={sessions ? String(done.length) : null} />
          <StatCard label="Average score" value={sessions ? (avg !== null ? avg.toFixed(1) : "No data yet") : null} />
          <StatCard label="Best score" value={sessions ? (best !== null ? best.toFixed(1) : "No data yet") : null} />
        </section>

        {/* History */}
        <section className="mt-8" aria-labelledby="history">
          <h2 id="history" className="heading-6">Your interviews</h2>
          {error && <p className="mt-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 body-6 text-danger">{error}</p>}

          {!sessions && !error && (
            <div className="mt-4 flex flex-col gap-2">
              {[0, 1, 2].map((i) => <div key={i} className="skeleton h-16" />)}
            </div>
          )}

          {sessions && sessions.length === 0 && (
            <div className="card mt-4 flex flex-col items-center gap-2 p-8 text-center">
              <ChatsCircle size={32} className="text-accent" />
              <p className="title-3">No interviews yet</p>
              <p className="max-w-sm body-6 text-muted">Your first session takes a few minutes. You will get a full rubric report at the end.</p>
              <ButtonLink href="/setup" className="mt-2">Start your first interview</ButtonLink>
            </div>
          )}

          {sessions && sessions.length > 0 && (
            <ul className="mt-4 flex flex-col gap-2">
              {sessions.map((s) => {
                const href = s.status === "completed" ? `/report/${s.session_id}` : s.status === "in_progress" ? `/interview/${s.session_id}` : `/session/${s.session_id}`;
                const action = s.status === "completed" ? "View report" : s.status === "in_progress" ? "Resume" : "Open lobby";
                return (
                  <li key={s.session_id}>
                    <Link href={href} className="card flex items-center justify-between gap-4 p-4 transition duration-300 ease-out hover:bg-surface-2">
                      <div>
                        <p className="body-4">
                          {s.topic} <span className="text-muted">· {s.difficulty}</span>
                        </p>
                        <p className="caption-5 text-muted">
                          {new Date(s.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · {s.question_count} questions
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        {s.total_score !== null ? (
                          <span className="heading-6 tabular-nums">{s.total_score.toFixed(1)}</span>
                        ) : (
                          <span className="chip">{s.status === "in_progress" ? "In progress" : "Not started"}</span>
                        )}
                        <span className="hidden items-center gap-1 caption-4 text-muted sm:flex">
                          {action} <ArrowRight size={14} />
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}

function StatCard({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="card p-4">
      <p className="caption-4 text-muted">{label}</p>
      {value === null ? <div className="skeleton mt-2 h-8 w-20" /> : <p className="heading-5 mt-2 tabular-nums">{value}</p>}
    </div>
  );
}
