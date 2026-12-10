"use client";

/** Signed in home: start a new interview and see past sessions. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BracketsCurly, ChatsCircle, CheckCircle, Cpu, Database, Graph, ShareNetwork, Star, Target, TreeStructure } from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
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
      <main id="main" className="mx-auto max-w-6xl px-4 py-10">
        {/* Welcome */}
        <section className="card card-glow flex flex-col items-center gap-8 p-6 sm:flex-row sm:p-10">
          <div className="grid-bg pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(90deg,black,transparent_70%)]" aria-hidden="true" />
          <div className="relative">
            <div className="pointer-events-none absolute inset-0 scale-125 rounded-full bg-accent/20 blur-3xl" aria-hidden="true" />
            <NovaAvatar size={150} />
          </div>
          <div className="relative flex-1 text-center sm:text-left">
            <p className="eyebrow flex items-center justify-center gap-2 sm:justify-start">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
              </span>
              Nova is ready
            </p>
            <h1 className="heading-3 mt-3">Welcome back{user ? `, ${user.full_name.split(" ")[0]}` : ""}</h1>
            <p className="mt-3 max-w-lg body-6 text-muted">Pick a subject and start a spoken mock interview. It takes about 12 minutes for three questions.</p>
          </div>
          <ButtonLink href="/setup" size="lg" className="relative shadow-[0_10px_30px_-10px_rgba(184,243,107,0.6)]">
            Start an interview <ArrowRight size={18} />
          </ButtonLink>
        </section>

        {/* Stats */}
        <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Your stats">
          <StatCard icon={CheckCircle} label="Interviews completed" value={sessions ? String(done.length) : null} />
          <StatCard icon={Target} label="Average score" value={sessions ? (avg !== null ? avg.toFixed(1) : "—") : null} hint={avg === null ? "Finish an interview to see it" : "out of 10"} />
          <StatCard icon={Star} label="Best score" value={sessions ? (best !== null ? best.toFixed(1) : "—") : null} hint={best === null ? "Your top result shows here" : "out of 10"} />
        </section>

        {/* History */}
        <section className="mt-10" aria-labelledby="history">
          <div className="flex items-end justify-between">
            <h2 id="history" className="heading-6">Your interviews</h2>
            {sessions && sessions.length > 0 && <span className="caption-4 text-muted">{sessions.length} total</span>}
          </div>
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
                    <Link href={href} className="card card-hover group flex items-center justify-between gap-4 p-4">
                      <div className="flex min-w-0 items-center gap-4">
                        <span className="icon-tile h-11 w-11">
                          {(() => {
                            const I = TOPIC_ICON[s.topic] ?? ChatsCircle;
                            return <I size={20} />;
                          })()}
                        </span>
                        <div className="min-w-0">
                        <p className="body-4">
                          {s.topic} <span className="text-muted">· {s.difficulty}</span>
                        </p>
                        <p className="caption-5 text-muted">
                          {new Date(s.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · {s.question_count} questions
                        </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        {s.total_score !== null ? (
                          <span className={`heading-6 tabular-nums ${s.total_score >= 7 ? "text-accent" : s.total_score >= 4 ? "text-warn" : "text-danger"}`}>
                            {s.total_score.toFixed(1)}
                          </span>
                        ) : (
                          <span className={`chip ${s.status === "in_progress" ? "chip-warn" : ""}`}>{s.status === "in_progress" ? "In progress" : "Not started"}</span>
                        )}
                        <span className="hidden items-center gap-1 caption-4 text-muted transition group-hover:text-accent sm:flex">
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

const TOPIC_ICON: Record<string, Icon> = {
  DSA: Graph,
  OOP: BracketsCurly,
  DBMS: Database,
  OS: Cpu,
  CN: ShareNetwork,
  "System Design": TreeStructure,
};

function StatCard({ icon: I, label, value, hint }: { icon: Icon; label: string; value: string | null; hint?: string }) {
  return (
    <div className="card card-hover flex items-start gap-4 p-5">
      <span className="icon-tile h-11 w-11">
        <I size={20} weight="duotone" />
      </span>
      <div className="min-w-0">
        <p className="caption-4 text-muted">{label}</p>
        {value === null ? <div className="skeleton mt-2 h-8 w-20" /> : <p className="heading-4 mt-1 tabular-nums">{value}</p>}
        {hint && value !== null && <p className="mt-0.5 caption-5 text-faint">{hint}</p>}
      </div>
    </div>
  );
}
