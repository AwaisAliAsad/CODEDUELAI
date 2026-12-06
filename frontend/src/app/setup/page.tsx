"use client";

/** Choose topic, level and number of questions, then create the session. */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BracketsCurly, Cpu, Database, TreeStructure, Graph, ShareNetwork, Minus, Plus } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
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
      <main id="main" className="mx-auto max-w-4xl px-4 py-8">
        <p className="caption-4 text-accent">New interview</p>
        <h1 className="heading-4 mt-2">What do you want to practise?</h1>
        <p className="mt-2 body-6 text-muted">Pick a subject and a level. Nova will ask the questions out loud and follow up on anything you miss.</p>

        <section className="mt-8" aria-labelledby="topic-label">
          <h2 id="topic-label" className="title-3">Subject</h2>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
            {TOPICS.map((t) => {
              const active = topic === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => setTopic(t.key)}
                  aria-pressed={active}
                  className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition duration-300 ease-out active:scale-[0.98] ${
                    active ? "border-accent bg-accent/10" : "border-line bg-surface-1 hover:bg-surface-2"
                  }`}
                >
                  <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${active ? "bg-accent text-accent-ink" : "bg-surface-3 text-white"}`}>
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
            <h2 id="level-label" className="title-3">Level</h2>
            <div className="mt-2 grid grid-cols-3 gap-2 rounded-2xl border border-line bg-surface-1 p-2">
              {LEVELS.map((l) => (
                <button
                  key={l.key}
                  onClick={() => setDifficulty(l.key)}
                  aria-pressed={difficulty === l.key}
                  className={`rounded-lg px-2 py-2 transition duration-300 ease-out ${
                    difficulty === l.key ? "bg-white text-black" : "text-muted hover:text-white"
                  }`}
                >
                  <span className="block button-sm">{l.key}</span>
                  <span className="hidden caption-5 opacity-70 sm:block">{l.note}</span>
                </button>
              ))}
            </div>
          </section>

          <section aria-labelledby="count-label">
            <h2 id="count-label" className="title-3">Questions</h2>
            <div className="mt-2 flex items-center justify-between rounded-2xl border border-line bg-surface-1 p-2">
              <button onClick={() => setCount((c) => Math.max(1, c - 1))} className="rounded-lg p-3 hover:bg-surface-3" aria-label="Fewer questions">
                <Minus size={16} />
              </button>
              <div className="text-center">
                <p className="heading-6 tabular-nums">{count}</p>
                <p className="caption-5 text-muted">about {count * 4} minutes</p>
              </div>
              <button onClick={() => setCount((c) => Math.min(5, c + 1))} className="rounded-lg p-3 hover:bg-surface-3" aria-label="More questions">
                <Plus size={16} />
              </button>
            </div>
          </section>
        </div>

        {error && <p className="mt-6 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 body-6 text-danger">{error}</p>}

        <div className="mt-8 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="caption-2 text-muted">
            {topic} · {difficulty} · {count} question{count > 1 ? "s" : ""} with up to 2 follow ups each
          </p>
          <Button size="lg" onClick={create} disabled={loading}>
            {loading ? "Creating" : "Continue to lobby"}
          </Button>
        </div>
      </main>
    </>
  );
}
