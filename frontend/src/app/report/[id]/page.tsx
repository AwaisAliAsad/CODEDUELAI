"use client";

/** Final report: total score, rubric breakdown, feedback, per question review, transcript. */

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowRight, CaretDown, CheckCircle, Lightbulb, ShieldCheck, ShieldWarning, Warning, XCircle } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import { ButtonLink } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { CriterionResult, interviewApi, QuestionResult, Report, Rubric } from "@/lib/api";

const LEVEL_TONE = ["text-danger", "text-warn", "text-white", "text-accent"];

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const user = useAuth();
  const [report, setReport] = useState<Report | null>(null);
  const [rubric, setRubric] = useState<Rubric | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    Promise.all([interviewApi.report(id), interviewApi.rubric()])
      .then(([r, rb]) => {
        setReport(r);
        setRubric(rb);
      })
      .catch((err) => setError(err.message));
  }, [user, id]);

  if (error) {
    return (
      <>
        <AppHeader user={user} />
        <main id="main" className="mx-auto max-w-5xl px-4 py-8">
          <p className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 body-6 text-danger">{error}</p>
        </main>
      </>
    );
  }

  if (!report || !rubric) {
    return (
      <>
        <AppHeader user={user} />
        <main id="main" className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-8">
          <div className="skeleton h-48" />
          <div className="skeleton h-80" />
        </main>
      </>
    );
  }

  const behaviour = report.criteria.filter((c) => c.group === "behaviour");
  const answer = report.criteria.filter((c) => c.group === "answer");
  const overallLevel = report.total_score >= 75 ? "Strong" : report.total_score >= 50 ? "Competent" : report.total_score >= 25 ? "Developing" : "Beginner";

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-5xl px-4 py-8">
        {/* Summary */}
        <section className="card grid gap-6 p-6 sm:p-8 md:grid-cols-[auto_1fr] md:items-center">
          <ScoreRing value={report.total_score} />
          <div>
            <p className="caption-4 text-accent">
              {report.topic} · {report.difficulty} · {new Date(report.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
            </p>
            <h1 className="heading-4 mt-2">Overall: {overallLevel}</h1>
            <p className="mt-2 body-6 text-muted">{report.feedback.summary}</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <HalfBar label="Behaviour (facial activity)" points={report.behaviour_score} max={report.behaviour_weight ?? rubric.behaviour_weight} tone="bg-accent" />
              <HalfBar label="Answer quality" points={report.answer_score} max={report.answer_weight ?? rubric.answer_weight} tone="bg-white" />
            </div>
            {report.integrity.penalty > 0 && (
              <p className="mt-2 caption-2 text-muted">
                Rubric score {report.rubric_score} minus <span className="text-danger">{report.integrity.penalty}</span> integrity deduction = {report.total_score}
              </p>
            )}
          </div>
        </section>

        {report.warnings.length > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            {report.warnings.map((w) => (
              <p key={w} className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 caption-2 text-warn">
                <Warning size={18} className="shrink-0" /> {w}
              </p>
            ))}
          </div>
        )}

        {/* Rubric */}
        <section className="mt-8" aria-labelledby="rubric">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="rubric" className="heading-6">Rubric breakdown</h2>
              <p className="mt-1 caption-2 text-muted">Each criterion is scored 0 to 100 and placed on a four level scale with a written descriptor.</p>
            </div>
            <div className="flex gap-2">
              {rubric.levels.map((l, i) => (
                <span key={l.name} className={`chip ${LEVEL_TONE[i]}`}>{l.name} {l.min}+</span>
              ))}
            </div>
          </div>
          <CriteriaGroup title={`Behaviour · ${report.behaviour_weight ?? rubric.behaviour_weight} points`} items={behaviour} rubric={rubric} />
          <CriteriaGroup title={`Answer quality · ${report.answer_weight ?? rubric.answer_weight} points`} items={answer} rubric={rubric} />
        </section>

        {/* Integrity */}
        <section className="card mt-8 p-6" aria-labelledby="integrity">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="integrity" className="flex items-center gap-2 heading-6">
                {report.integrity.events.some((e) => e.penalty > 0) ? (
                  <ShieldWarning size={22} className="text-danger" />
                ) : (
                  <ShieldCheck size={22} className="text-accent" />
                )}
                Integrity
              </h2>
              <p className="mt-1 caption-2 text-muted">
                Another person in the camera, tab switches over {rubric.integrity.grace_seconds} seconds, screenshots, copy and paste are deducted from the total.
                Looking away is a warning the first {rubric.integrity.free_gaze_warnings} times. Total deduction is capped at {rubric.integrity.cap} points.
                Camera or microphone problems are technical issues and never cost marks. A recruiter reviews every event and can dismiss false alarms.
              </p>
              {report.accommodated && (
                <p className="mt-1 caption-2 text-white">Accessible mode: behaviour was not assessed and your answers count for the full score.</p>
              )}
            </div>
            <span className={`chip ${report.integrity.penalty ? "border-danger/50 text-danger" : "border-accent/50 text-accent"}`}>
              {report.integrity.penalty ? `−${report.integrity.penalty} points` : "No deductions"}
            </span>
          </div>
          {report.integrity.events.length === 0 ? (
            <p className="mt-4 body-6 text-muted">Nothing was flagged during your interview. Well done.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-2">
              {report.integrity.events.map((e, i) => (
                <li key={i} className={`flex items-start justify-between gap-4 rounded-xl border border-line bg-surface-2 px-4 py-3 ${e.dismissed ? "opacity-60" : ""}`}>
                  <div>
                    <p className="body-4">
                      {e.label}
                      {e.seconds_away ? <span className="caption-5 text-muted"> · {e.seconds_away}s</span> : null}
                      {e.dismissed && <span className="caption-5 text-accent"> · dismissed by recruiter</span>}
                    </p>
                    <p className="caption-2 text-muted">{e.reason}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`body-4 tabular-nums ${e.penalty ? "text-danger" : "text-muted"}`}>{e.penalty ? `−${e.penalty}` : e.technical ? "Technical issue" : e.dismissed ? "No penalty" : "Warning"}</p>
                    <p className="caption-5 text-faint">
                      {new Date(e.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Feedback */}
        <section className="mt-8 grid gap-4 md:grid-cols-2" aria-label="Feedback">
          <div className="card p-6">
            <h2 className="title-2">What went well</h2>
            {report.feedback.strengths.length ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {report.feedback.strengths.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 caption-4 text-accent">
                    <CheckCircle size={14} weight="fill" /> {s}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 body-6 text-muted">No key concepts were covered yet. The tips on the right are a good place to start.</p>
            )}
            <p className="mt-6 title-4">Behaviour tip</p>
            <p className="mt-1 body-6 text-muted">{report.feedback.behaviour_tip}</p>
          </div>
          <div className="card p-6">
            <h2 className="title-2">Study next</h2>
            <p className="caption-5 text-muted">Retrieved from the CodeDuel knowledge base</p>
            <ul className="mt-4 flex flex-col gap-4">
              {report.feedback.improvements.map((i) => (
                <li key={i.concept} className="flex gap-2">
                  <Lightbulb size={18} className="mt-0.5 shrink-0 text-warn" />
                  <div>
                    <p className="body-4 capitalize">{i.concept}</p>
                    <p className="body-6 text-muted">{i.tip}</p>
                  </div>
                </li>
              ))}
              {report.feedback.improvements.length === 0 && <li className="body-6 text-muted">You covered every key concept. Try a harder level next.</li>}
            </ul>
          </div>
        </section>

        {/* Questions */}
        <section className="mt-8" aria-labelledby="questions">
          <h2 id="questions" className="heading-6">Question by question</h2>
          <div className="mt-4 flex flex-col gap-2">
            {report.questions.map((q, i) => <QuestionCard key={q.question_id} q={q} index={i} />)}
          </div>
        </section>

        {/* Transcript */}
        <details className="card group mt-8 p-6">
          <summary className="flex cursor-pointer list-none items-center justify-between title-3">
            Full transcript
            <CaretDown size={18} className="transition duration-300 ease-out group-open:rotate-180" />
          </summary>
          <div className="mt-4 flex flex-col gap-2">
            {report.transcript.map((m, i) => (
              <p key={i} className="body-6">
                <span className={`body-4 ${m.speaker === "AI" ? "text-accent" : "text-white"}`}>{m.speaker === "AI" ? "Nova" : "You"}: </span>
                <span className="text-muted">{m.text}</span>
              </p>
            ))}
          </div>
        </details>

        <div className="mt-8 flex flex-wrap gap-2">
          <ButtonLink href="/setup" size="lg">Practise again <ArrowRight size={18} /></ButtonLink>
          <ButtonLink href="/dashboard" variant="secondary" size="lg">Back to dashboard</ButtonLink>
        </div>
      </main>
    </>
  );
}

function ScoreRing({ value }: { value: number }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-36 w-36">
      <svg viewBox="0 0 128 128" className="h-36 w-36 -rotate-90" aria-hidden="true">
        <circle cx="64" cy="64" r={r} stroke="#272727" strokeWidth="10" fill="none" />
        <circle cx="64" cy="64" r={r} stroke="#B8F36B" strokeWidth="10" fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * value) / 100} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="heading-4 tabular-nums">{value.toFixed(1)}</span>
        <span className="caption-5 text-muted">out of 100</span>
      </div>
    </div>
  );
}

function HalfBar({ label, points, max, tone }: { label: string; points: number; max: number; tone: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2 p-3">
      <div className="flex justify-between caption-4">
        <span className="text-muted">{label}</span>
        <span className="tabular-nums">{points} / {max}</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-surface-3">
        <div className={`h-2 rounded-full ${tone}`} style={{ width: `${(points / max) * 100}%` }} />
      </div>
    </div>
  );
}

function CriteriaGroup({ title, items, rubric }: { title: string; items: CriterionResult[]; rubric: Rubric }) {
  return (
    <div className="card mt-4 overflow-hidden">
      <p className="border-b border-line bg-surface-2 px-4 py-2 title-4">{title}</p>
      <ul>
        {items.map((c) => {
          const def = rubric.criteria.find((d) => d.key === c.key);
          return (
            <li key={c.key} className="border-b border-line last:border-b-0">
              <details className="group">
                <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-4 p-4 sm:grid-cols-[200px_1fr_auto]">
                  <div>
                    <p className="body-4">{c.label}</p>
                    <p className="caption-5 text-muted">Weight {c.weight} points</p>
                  </div>
                  <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
                    <div className="h-2 rounded-full bg-surface-3">
                      <div className="h-2 rounded-full bg-accent" style={{ width: `${c.score}%` }} />
                    </div>
                    <p className="mt-1 caption-5 text-muted">{c.descriptor}</p>
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    <div>
                      <p className="body-4 tabular-nums">{c.points} / {c.weight}</p>
                      <p className={`caption-3 ${LEVEL_TONE[c.level_index]}`}>{c.level}</p>
                    </div>
                    <CaretDown size={16} className="text-muted transition duration-300 ease-out group-open:rotate-180" />
                  </div>
                </summary>
                {def && (
                  <div className="grid gap-4 bg-surface-2 px-4 py-4 sm:grid-cols-2">
                    <div>
                      <p className="caption-3 text-muted">How it is measured</p>
                      <p className="mt-1 body-6">{def.measures}</p>
                      <p className="mt-2 caption-3 text-muted">Why this weight</p>
                      <p className="mt-1 body-6">{def.why}</p>
                    </div>
                    <ol className="flex flex-col gap-1">
                      {def.levels.map((d, i) => (
                        <li key={i} className={`rounded-lg px-2 py-1 caption-2 ${i === c.level_index ? "bg-surface-3 text-white" : "text-muted"}`}>
                          <span className={`caption-3 ${LEVEL_TONE[i]}`}>{rubric.levels[i].name}: </span>
                          {d}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function QuestionCard({ q, index }: { q: QuestionResult; index: number }) {
  return (
    <details className="card group p-4">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4">
        <div>
          <p className="caption-4 text-muted">Question {index + 1}</p>
          <p className="mt-1 body-5">{q.prompt}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="chip tabular-nums">{q.answered ? `${q.concept}% concepts` : "Not answered"}</span>
          <CaretDown size={16} className="text-muted transition duration-300 ease-out group-open:rotate-180" />
        </div>
      </summary>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <p className="caption-3 text-muted">Your answers</p>
          {q.answers.length ? (
            q.answers.map((a, i) => (
              <p key={i} className="mt-2 rounded-xl bg-surface-2 px-3 py-2 body-6">
                {a.is_followup && <span className="caption-3 text-accent">Follow up · </span>}
                {a.text}
              </p>
            ))
          ) : (
            <p className="mt-2 body-6 text-muted">No answer given.</p>
          )}
          <div className="mt-4 grid grid-cols-3 gap-2">
            <Mini label="Concepts" value={q.concept} />
            <Mini label="Accuracy" value={q.accuracy} />
            <Mini label="Clarity" value={q.clarity} />
          </div>
        </div>
        <div>
          <p className="caption-3 text-muted">Key concepts</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {q.covered_concepts.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 caption-4 text-accent">
                <CheckCircle size={12} weight="fill" /> {c}
              </span>
            ))}
            {q.missing_concepts.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 caption-4 text-danger">
                <XCircle size={12} weight="fill" /> {c}
              </span>
            ))}
          </div>
          <p className="mt-4 caption-3 text-muted">Model answer</p>
          <p className="mt-1 body-6 text-muted">{q.reference_answer}</p>
        </div>
      </div>
    </details>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-surface-2 p-2 text-center">
      <p className="caption-5 text-muted">{label}</p>
      <p className="body-4 tabular-nums">{Math.round(value)}</p>
    </div>
  );
}
