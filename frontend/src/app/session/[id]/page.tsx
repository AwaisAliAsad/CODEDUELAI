"use client";

/**
 * Lobby before the interview: meet Nova, give informed consent, then check
 * camera, microphone and speakers. The camera starts only after consent.
 */

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { CheckCircle, Circle, SpeakerHigh, Warning, ShieldCheck, ScanSmiley } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import { Button } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";
import CameraTile from "@/components/interview/CameraTile";
import { useAuth } from "@/hooks/useAuth";
import { useFaceMonitor } from "@/hooks/useFaceMonitor";
import { enterFullscreen } from "@/hooks/useBrowserMonitor";
import { faceReferenceKey } from "@/hooks/useProctoring";
import { useVoice } from "@/hooks/useVoice";
import { voiceReady } from "@/lib/nova";
import ConsentCard from "@/components/interview/ConsentCard";
import { ConsentIn, interviewApi, Rubric, Session } from "@/lib/api";
import { LivenessChallenge } from "@/lib/proctor/detectors";

export default function Lobby() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const user = useAuth();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [heardVoice, setHeardVoice] = useState(false);
  const [rubric, setRubric] = useState<Rubric | null>(null);
  const [saving, setSaving] = useState(false);
  const [consentError, setConsentError] = useState("");

  const consented = !!session?.consent_given;
  const accommodated = session?.monitoring_mode === "accommodated";
  // No camera before consent, and never in accessible mode
  const { videoRef, live, metrics, liveScore, signalsRef, setFastMode } = useFaceMonitor(consented && !accommodated, {
    onReference: (d) => sessionStorage.setItem(faceReferenceKey(id), JSON.stringify(d)),
  });
  const voice = useVoice(() => {});

  useEffect(() => {
    if (!user) return;
    interviewApi
      .get(id)
      .then((s) => {
        if (s.status === "completed") router.replace(`/report/${id}`);
        setSession(s);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Session not found."));
    interviewApi.rubric().then(setRubric).catch(() => undefined);
  }, [user, id, router]);

  async function giveConsent(data: ConsentIn) {
    setSaving(true);
    setConsentError("");
    try {
      setSession(await interviewApi.consent(id, data));
    } catch (err) {
      setConsentError(err instanceof Error ? err.message : "Could not save your consent.");
    } finally {
      setSaving(false);
    }
  }

  async function join() {
    await enterFullscreen(); // needs this click; refusal is never held against the candidate
    router.push(`/interview/${id}`);
  }

  const firstName = user?.full_name.split(" ")[0] || "there";
  const checks = [
    ...(accommodated ? [] : [{ label: "Camera sees your face", ok: live.faceVisible, hint: live.error || "Sit centred, with light on your face." }]),
    ...(accommodated ? [] : [{ label: "Voice input available", ok: voice.sttSupported, hint: "Use Chrome or Edge for voice. You can still type." }]),
    { label: "You can hear Nova", ok: heardVoice, hint: "Press Play test voice and check your volume." },
  ];
  const integrity = rubric?.integrity;

  const [soundCheck, setSoundCheck] = useState("");

  /** Plays a short tone and reports what the browser allows, so a silent setup can be diagnosed. */
  async function checkSound(): Promise<string> {
    try {
      const ctx = new AudioContext();
      if (ctx.state === "suspended") await ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.15;
      osc.frequency.value = 660;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
      const state = ctx.state;
      setTimeout(() => ctx.close().catch(() => undefined), 800);
      return state === "running" ? "" : `Chrome is blocking sound on this page (audio ${state}).`;
    } catch {
      return "This browser cannot play sound from the page.";
    }
  }

  async function testVoice() {
    setSoundCheck("");
    const problem = await checkSound();
    const engine = voiceReady() ? "her natural voice" : "the browser voice (her natural voice is still loading)";
    setSoundCheck(
      problem ||
        `You should hear a short beep, then Nova speaking with ${engine}. If you hear nothing at all, the tab or site is muted in Chrome, or your Mac's sound output is off.`
    );
    await voice.speak(`Hi ${firstName}, I'm Nova. Can you hear me clearly?`);
    setHeardVoice(true);
  }

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        {error && <p className="mb-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 body-6 text-danger">{error}</p>}

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Meet Nova */}
          <section className="card flex flex-col items-center gap-6 p-8 text-center">
            <NovaAvatar mood={voice.speaking ? "speaking" : "idle"} size={200} />
            <div>
              <p className="caption-4 text-accent">Your interviewer</p>
              <h1 className="heading-5 mt-2">Meet Nova</h1>
              <p className="mx-auto mt-2 max-w-md body-6 text-muted">
                Nova is an AI interviewer. She asks questions out loud, listens to your answers, and asks follow ups
                when you miss something, just like a real panel.
              </p>
            </div>

            {session ? (
              <div className="grid w-full grid-cols-3 gap-2">
                <Stat label="Topic" value={session.topic} />
                <Stat label="Level" value={session.difficulty} />
                <Stat label="Questions" value={`${session.question_count} · ~${session.estimated_minutes} min`} />
              </div>
            ) : (
              <div className="grid w-full grid-cols-3 gap-2">
                {[0, 1, 2].map((i) => <div key={i} className="skeleton h-16" />)}
              </div>
            )}

            <div className="w-full rounded-xl border border-line bg-surface-2 p-4 text-left">
              <p className="title-4">How you are scored</p>
              <div className="mt-2 flex h-2 overflow-hidden rounded-full">
                <span className="w-1/2 bg-accent" />
                <span className="w-1/2 bg-white" />
              </div>
              <div className="mt-2 flex justify-between caption-5 text-muted">
                <span>50% behaviour: presence, eye contact, composure</span>
                <span>50% answers</span>
              </div>
            </div>
          </section>

          {/* Consent first, then device checks */}
          {session && !consented ? (
            <ConsentCard retentionDays={integrity?.retention_days ?? 180} saving={saving} error={consentError} onSubmit={giveConsent} />
          ) : (
            <section className="flex flex-col gap-4">
              {accommodated ? (
                <p className="card p-4 body-6 text-muted">
                  Accessible mode: your camera and microphone stay off. Your answers count for the full score and a
                  recruiter reviews the interview. Browser activity is still monitored.
                </p>
              ) : (
                <CameraTile videoRef={videoRef} live={live} metrics={metrics} liveScore={liveScore} />
              )}

              <div className="card p-4">
                <p className="title-4">Ready check</p>
                <ul className="mt-2 flex flex-col gap-2">
                  {checks.map((c) => (
                    <li key={c.label} className="flex items-start gap-2">
                      {c.ok ? <CheckCircle size={20} weight="fill" className="text-accent" /> : <Circle size={20} className="text-faint" />}
                      <div>
                        <p className="body-5">{c.label}</p>
                        {!c.ok && <p className="caption-5 text-muted">{c.hint}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
                <Button variant="secondary" size="sm" className="mt-4" onClick={testVoice} disabled={voice.speaking}>
                  <SpeakerHigh size={16} />
                  {voice.speaking ? "Playing" : "Play test voice"}
                </Button>
                {soundCheck && <p role="status" className="mt-2 caption-2 text-muted">{soundCheck}</p>}
              </div>

              {!accommodated && session && (
                <LivenessCheck
                  ready={live.ready && !live.error}
                  status={session.liveness_status}
                  signals={signalsRef}
                  setFastMode={setFastMode}
                  onDone={async (status, details) => setSession(await interviewApi.liveness(id, status, details))}
                />
              )}

              <div className="card p-4">
                <p className="flex items-center gap-2 title-4">
                  <ShieldCheck size={18} className="text-accent" /> Interview rules
                </p>
                <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 caption-2 text-muted">
                  <li>
                    Stay on this tab in full screen. If you leave, Nova asks you to return. After {integrity?.grace_seconds ?? 3} seconds,
                    marks are deducted.
                  </li>
                  {!accommodated && <li>Sit alone. Another person or another voice is flagged for review.</li>}
                  {!accommodated && (
                    <li>
                      Keep your eyes on the screen. The first {integrity?.free_gaze_warnings ?? 2} look away warnings are free.
                    </li>
                  )}
                  <li>Copying, pasting and screenshots are blocked and recorded.</li>
                  <li>
                    Deductions are capped at {integrity?.cap ?? 30} points. Every event and its reason is in your report, and a
                    recruiter can dismiss false alarms.
                  </li>
                </ul>
              </div>

              {!accommodated && !live.faceVisible && (
                <p className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 caption-2 text-warn">
                  <Warning size={18} className="shrink-0" />
                  Behaviour is half of your score. Without a visible face those criteria score 0.
                </p>
              )}

              <Button size="lg" onClick={join} disabled={!session}>
                Join interview with Nova
              </Button>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2 p-2">
      <p className="caption-5 text-muted">{label}</p>
      <p className="body-4">{value}</p>
    </div>
  );
}

/**
 * Optional liveness check: turn your head to each side and blink.
 * Runs in the browser; only the result (passed, failed, skipped) is sent.
 */
function LivenessCheck({
  ready,
  status,
  signals,
  setFastMode,
  onDone,
}: {
  ready: boolean;
  status: string | null;
  signals: ReturnType<typeof useFaceMonitor>["signalsRef"];
  setFastMode: (on: boolean) => void;
  onDone: (status: "passed" | "failed" | "skipped", details: Record<string, boolean>) => Promise<void>;
}) {
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState({ left: false, right: false, blink: false });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    setFastMode(false);
  }, [setFastMode]);

  function start() {
    const challenge = new LivenessChallenge(Date.now());
    setRunning(true);
    setFastMode(true);
    timer.current = setInterval(() => {
      const s = signals.current;
      const result = challenge.update(Date.now(), s.yaw, s.ear);
      setSteps({ left: challenge.left, right: challenge.right, blink: challenge.blink });
      if (result !== "running") {
        if (timer.current) clearInterval(timer.current);
        setFastMode(false);
        setRunning(false);
        onDone(result, { turned_one_way: challenge.left, turned_other_way: challenge.right, blinked: challenge.blink }).catch(() => undefined);
      }
    }, 100);
  }

  const done = status === "passed" || status === "failed" || status === "skipped";
  return (
    <div className="card p-4">
      <p className="flex items-center gap-2 title-4">
        <ScanSmiley size={18} className="text-accent" /> Liveness check (optional)
      </p>
      <p className="mt-1 caption-2 text-muted">
        Shows the camera is live, not a photo or a recording. Takes about 10 seconds.
      </p>
      {running && (
        <ul className="mt-2 flex flex-col gap-1">
          {[
            ["Turn your head to one side", steps.left || steps.right],
            ["Turn your head to the other side", steps.left && steps.right],
            ["Blink once", steps.blink],
          ].map(([label, ok]) => (
            <li key={label as string} className="flex items-center gap-2 body-6">
              {ok ? <CheckCircle size={18} weight="fill" className="text-accent" /> : <Circle size={18} className="text-faint" />}
              {label}
            </li>
          ))}
        </ul>
      )}
      {done ? (
        <p className={`mt-2 body-5 ${status === "passed" ? "text-accent" : "text-muted"}`}>
          {status === "passed"
            ? "Passed. Thanks."
            : status === "failed"
            ? "Not completed. A recruiter may ask you to verify again; you can still join."
            : "Skipped. You can still join."}
        </p>
      ) : (
        !running && (
          <div className="mt-4 flex gap-2">
            <Button variant="secondary" size="sm" onClick={start} disabled={!ready}>
              Start check
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onDone("skipped", {})}>
              Skip
            </Button>
          </div>
        )
      )}
    </div>
  );
}
