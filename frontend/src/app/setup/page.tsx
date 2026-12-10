"use client";

/** Choose topic, level and number of questions, then create the session. */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BracketsCurly, Cpu, Database, TreeStructure, Graph, ShareNetwork, Minus, Plus } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import VoicePicker from "@/components/interview/VoicePicker";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { interviewApi } from "@/lib/api";

const TOPICS = [
  { key: "DSA", name: "Data structures and algorithms", icon: Graph },
  { key: "OOP", name: "Object oriented programming", icon: BracketsCurly },
  { key: "DBMS", name: "Databases", icon: Database },
  { key: "OS", name: "Operating systems", icon: Cpu },
  { key: "CN", name: "Computer networks", icon: ShareNetwork },
  { key: "System Design", name: "System design", icon: TreeStructure },
];
const LEVELS = [
  { key: "Easy", note: "Core definitions" },
  { key: "Medium", note: "Trade offs and examples" },
  { key: "Hard", note: "Deep reasoning" },
];

export default function SetupPage() {
  const user = useAuth();
  const router = useRouter();
  const [topic, setTopic] = useState("DSA");
  const [difficulty, setDifficulty] = useState("Easy");
  const [count, setCount] = useState(3);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    setLoading(true);
    setError("");
    try {
      const s = await interviewApi.setup(topic, difficulty, count);
      router.push(`/session/${s.session_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the interview.");
      setLoading(false);
    }
  }

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-5xl px-4 py-10">
        <p className="eyebrow">New interview</p>
        <h1 className="heading-3 mt-3">What do you want to practise?</h1>
        <p className="mt-2 max-w-xl body-6 text-muted">Pick a subject and a level. Nova will ask the questions out loud and follow up on anything you miss.</p>

        <section className="mt-8" aria-labelledby="topic-label">
          <h2 id="topic-label" className="title-2 flex items-center gap-2"><Step n={1} /> Subject</h2>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
            {TOPICS.map((t) => {
              const active = topic === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => setTopic(t.key)}
                  aria-pressed={active}
                  className={`group relative flex items-center gap-3 overflow-hidden rounded-2xl border p-4 text-left transition duration-300 ease-out active:scale-[0.98] ${
                    active
                      ? "border-accent/70 bg-accent/[0.08] shadow-[0_0_0_4px_rgba(184,243,107,0.08),0_20px_40px_-20px_rgba(184,243,107,0.35)]"
                      : "border-white/[0.08] bg-surface-1/80 hover:-translate-y-0.5 hover:border-white/20"
                  }`}
                >
                  {active && <span className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-accent/20 blur-2xl" aria-hidden="true" />}
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl transition ${active ? "bg-accent text-accent-ink" : "border border-white/10 bg-white/[0.04] text-white group-hover:text-accent"}`}>
                    <t.icon size={20} />
                  </span>
                  <span>
                    <span className="block body-4">{t.key}</span>
                    <span className="block caption-5 text-muted">{t.name}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <section aria-labelledby="level-label">
            <h2 id="level-label" className="title-2 flex items-center gap-2"><Step n={2} /> Level</h2>
            <div className="card mt-3 grid grid-cols-3 gap-2 p-2">
              {LEVELS.map((l) => (
                <button
                  key={l.key}
                  onClick={() => setDifficulty(l.key)}
                  aria-pressed={difficulty === l.key}
                  className={`rounded-xl px-2 py-2.5 transition duration-300 ease-out ${
                    difficulty === l.key ? "bg-white text-black shadow-lg" : "text-muted hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  <span className="block button-sm">{l.key}</span>
                  <span className="hidden caption-5 opacity-70 sm:block">{l.note}</span>
                </button>
              ))}
            </div>
          </section>

          <section aria-labelledby="count-label">
            <h2 id="count-label" className="title-2 flex items-center gap-2"><Step n={3} /> Questions</h2>
            <div className="card mt-3 flex items-center justify-between p-2">
              <button onClick={() => setCount((c) => Math.max(1, c - 1))} className="rounded-xl border border-white/10 p-3 transition hover:border-accent hover:text-accent" aria-label="Fewer questions">
                <Minus size={16} />
              </button>
              <div className="text-center">
                <p className="heading-6 tabular-nums">{count}</p>
                <p className="caption-5 text-muted">about {count * 4} minutes</p>
              </div>
              <button onClick={() => setCount((c) => Math.min(5, c + 1))} className="rounded-xl border border-white/10 p-3 transition hover:border-accent hover:text-accent" aria-label="More questions">
                <Plus size={16} />
              </button>
            </div>
          </section>
        </div>

        <VoicePicker />

        {error && <p className="mt-6 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 body-6 text-danger">{error}</p>}

        {/* Summary and start, kept in view at the bottom */}
        <div className="sticky bottom-4 z-20 mt-10">
          <div className="card flex flex-col items-start gap-3 p-3 pl-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="chip chip-accent">{topic}</span>
              <span className="chip">{difficulty}</span>
              <span className="chip">{count} question{count > 1 ? "s" : ""} · up to 2 follow ups each</span>
            </div>
            <Button size="lg" onClick={create} disabled={loading} className="shadow-[0_10px_30px_-10px_rgba(184,243,107,0.6)]">
            {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent-ink/30 border-t-accent-ink" aria-hidden="true" />}
            {loading ? "Setting up your interview…" : "Continue to lobby"}
            </Button>
          </div>
        </div>
      </main>
    </>
  );
}

function Step({ n }: { n: number }) {
  return <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/15 caption-3 text-accent">{n}</span>;
}
