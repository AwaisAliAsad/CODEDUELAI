"use client";

/** Lobby before the interview: meet Nova, check camera, microphone and speakers. */

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { CheckCircle, Circle, SpeakerHigh, Warning, ShieldCheck } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import { Button } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";
import CameraTile from "@/components/interview/CameraTile";
import { useAuth } from "@/hooks/useAuth";
import { useFaceMonitor } from "@/hooks/useFaceMonitor";
import { useVoice } from "@/hooks/useVoice";
import { interviewApi, Session } from "@/lib/api";

export default function Lobby() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const user = useAuth();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [heardVoice, setHeardVoice] = useState(false);
  const { videoRef, live, metrics, liveScore } = useFaceMonitor(true);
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
  }, [user, id, router]);

  const firstName = user?.full_name.split(" ")[0] || "there";
  const checks = [
    { label: "Camera sees your face", ok: live.faceVisible, hint: live.error || "Sit centred, with light on your face." },
    { label: "Voice input available", ok: voice.sttSupported, hint: "Use Chrome or Edge for voice. You can still type." },
    { label: "You can hear Nova", ok: heardVoice, hint: "Press Play test voice and check your volume." },
  ];

  async function testVoice() {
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

          {/* Device checks */}
          <section className="flex flex-col gap-4">
            <CameraTile videoRef={videoRef} live={live} metrics={metrics} liveScore={liveScore} />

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
            </div>

            <div className="card p-4">
              <p className="flex items-center gap-2 title-4">
                <ShieldCheck size={18} className="text-accent" /> Interview rules
              </p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 caption-2 text-muted">
                <li>Stay on this tab. If you switch away, Nova asks you to return. After 3 seconds, 5 marks are deducted.</li>
                <li>Sit alone. Another person in the camera deducts 5 marks.</li>
                <li>Keep your eyes on the screen. Reading from somewhere else gets a warning, then marks are deducted.</li>
                <li>Copying, pasting and screenshots are blocked and recorded.</li>
                <li>Every deduction and its reason is listed in your report.</li>
              </ul>
            </div>

            {!live.faceVisible && (
              <p className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 caption-2 text-warn">
                <Warning size={18} className="shrink-0" />
                Behaviour is half of your score. Without a visible face those criteria score 0.
              </p>
            )}

            <Button size="lg" onClick={() => router.push(`/interview/${id}`)} disabled={!session}>
              Join interview with Nova
            </Button>
          </section>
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
