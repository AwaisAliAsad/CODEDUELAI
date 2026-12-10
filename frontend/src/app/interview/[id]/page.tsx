"use client";

/**
 * Live interview room.
 * Nova (left) talks and listens, the candidate's camera sits beside her,
 * and the transcript runs on the right like a chat.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowsOut,
  ArrowClockwise,
  Check,
  Keyboard,
  Lightbulb,
  Microphone,
  MicrophoneSlash,
  PaperPlaneRight,
  PhoneDisconnect,
  SkipForward,
  SpeakerHigh,
  SpeakerSlash,
} from "@phosphor-icons/react";
import Logo from "@/components/ui/Logo";
import { Button } from "@/components/ui/Button";
import NovaAvatar, { NovaMood } from "@/components/interview/NovaAvatar";
import CameraTile from "@/components/interview/CameraTile";
import ChatPanel from "@/components/interview/ChatPanel";
import { useAuth } from "@/hooks/useAuth";
import { faceReferenceKey, Notice, useProctoring } from "@/hooks/useProctoring";
import { enterFullscreen } from "@/hooks/useBrowserMonitor";
import { useVoice } from "@/hooks/useVoice";
import MonitorStrip from "@/components/interview/MonitorStrip";
import { ChatMessage, ChatState, interviewApi, Session } from "@/lib/api";
import { captionTail, localCommand } from "@/lib/voiceCommands";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function InterviewRoom() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const user = useAuth();

  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatState, setChatState] = useState<ChatState | null>(null);
  const [caption, setCaption] = useState("");
  const [thinking, setThinking] = useState(false);
  const [handsFree, setHandsFree] = useState(true);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [ending, setEnding] = useState(false);
  const [finished, setFinished] = useState(false); // saved: show "completed" and the report button
  const [elapsed, setElapsed] = useState(0);

  const busy = useRef(false);
  const started = useRef(false);
  const stateRef = useRef<ChatState | null>(null);
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;

  const sendRef = useRef<(text: string) => void>(() => {});
  const heardRef = useRef<(text: string) => void>(() => {});
  const interrupted = useRef(false);
  const confirmingEnd = useRef(false);
  const endRef = useRef<() => void>(() => {});
  const stopped = useRef(false); // "End interview" was pressed: Nova says nothing more, at once
  // Spoken words go through heardRef (call commands first), and talking over Nova stops her
  const voice = useVoice(
    (text) => heardRef.current(text),
    () => {
      interrupted.current = true;
    }
  );

  /**
   * Nova says one line. Her bubble and caption appear only when her voice starts,
   * and the caption grows word by word with the audio (never ahead of it).
   */
  const speakLine = useCallback(
    async (m: ChatMessage) => {
      if (stopped.current) return;
      let shown = false;
      const onCaption = (spoken: string) => {
        if (!shown) {
          shown = true;
          setThinking(false);
          setMessages((prev) => [...prev, m]);
        }
        setCaption(spoken);
      };
      await voice.speak(m.text, onCaption);
      onCaption(m.text);
    },
    [voice]
  );

  // Nova's messages one after another, each shown as she starts saying it
  const playAi = useCallback(
    async (aiMessages: ChatMessage[]) => {
      if (stopped.current) return;
      busy.current = true;
      interrupted.current = false;
      voice.prefetch(aiMessages.map((m) => m.text)); // prepare every line now, so there is no gap between them
      // Hands free: the microphone stays on while Nova talks, so the candidate can cut in like on a call
      if (handsFreeRef.current && stateRef.current?.mode !== "done") voice.listen();
      for (let i = 0; i < aiMessages.length; i++) {
        const m = aiMessages[i];
        if (stopped.current) break;
        if (interrupted.current) {
          setThinking(false);
          setMessages((prev) => [...prev, m]); // still in the transcript, just not read out
          continue;
        }
        if (i > 0) await wait(200); // a natural breath between sentences, not a fake typing delay
        await speakLine(m);
      }
      setThinking(false);
      busy.current = false;
      if (stopped.current) return;
      if (!interrupted.current) voice.resetHeard(); // what the mic heard so far was Nova herself
      if (handsFreeRef.current && stateRef.current?.mode !== "done") voice.listen();
    },
    [voice, speakLine]
  );

  const applyState = (s: ChatState) => {
    stateRef.current = s;
    setChatState(s);
  };

  // Candidate answer -> backend (RAG evaluation) -> Nova's reply
  const send = useCallback(
    async (text: string) => {
      const answer = text.trim();
      if (!answer || stopped.current || stateRef.current?.mode === "done") return;
      voice.stopSpeaking();
      voice.stopListening(false);
      setDraft("");
      setError("");
      setMessages((prev) => [...prev, { speaker: "You", text: answer, kind: "answer" }]);
      setThinking(true);
      try {
        const turn = await interviewApi.chat(id, answer);
        if (stopped.current) return; // ended while Nova was thinking: her reply is not said
        applyState(turn.state);
        await playAi(turn.messages.filter((m) => m.speaker === "AI"));
      } catch (err) {
        setThinking(false);
        setError(err instanceof Error ? err.message : "Could not send your answer.");
      }
    },
    [id, playAi, voice]
  );
  sendRef.current = send;

  // Commands for the call itself; everything else (answers, repeat, hint, skip) goes to Nova
  const onHeard = useCallback(
    async (text: string) => {
      if (stopped.current) return;
      const command = localCommand(text, confirmingEnd.current);
      const resume = () => {
        if (handsFreeRef.current && stateRef.current?.mode !== "done") voice.listen();
      };
      const reply = async (line: string) => {
        setMessages((prev) => [...prev, { speaker: "You", text, kind: "command" }]);
        await speakLine({ speaker: "AI", text: line, kind: "ack" });
        voice.resetHeard();
        resume();
      };
      if (confirmingEnd.current) {
        confirmingEnd.current = false;
        if (command === "yes") {
          setMessages((prev) => [...prev, { speaker: "You", text, kind: "command" }]);
          endRef.current();
          return;
        }
        if (command === "no") return reply("Okay, let's keep going.");
      }
      switch (command) {
        case "end":
          confirmingEnd.current = true;
          return reply("Do you want to end the interview now? Say yes to end it, or no to keep going.");
        case "stop":
          voice.stopSpeaking();
          voice.resetHeard();
          return resume();
        case "mute":
          voice.setMuted(true);
          setMessages((prev) => [...prev, { speaker: "You", text, kind: "command" }]);
          voice.resetHeard();
          return resume();
        case "unmute":
          voice.setMuted(false);
          return reply("I'm back. You can hear me again.");
        default:
          return send(text);
      }
    },
    [send, voice, speakLine]
  );
  heardRef.current = onHeard;

  // Start: Nova greets and asks the first question (or resumes after a reload)
  useEffect(() => {
    if (!user || started.current) return;
    started.current = true;
    interviewApi
      .get(id)
      .then((s) => {
        if (!s.consent_given) {
          router.replace(`/session/${id}`); // consent always comes first, in the lobby
          return;
        }
        setSession(s);
      })
      .catch(() => {});
    interviewApi
      .start(id)
      .then(async (turn) => {
        applyState(turn.state);
        const isResume = turn.messages.length > 2 && turn.messages.some((m) => m.speaker === "You");
        if (isResume) {
          setMessages(turn.messages.slice(0, -1));
          await playAi(turn.messages.slice(-1));
        } else {
          await playAi(turn.messages);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not start the interview."));
  }, [user, id, playAi, router]);

  // Watchdog: when it is the candidate's turn, the microphone must be on. If the browser's
  // speech recognition died (Chrome stops it now and then), start it again.
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const thinkingRef = useRef(false);
  thinkingRef.current = thinking;
  const endingRef = useRef(false);
  endingRef.current = ending;
  useEffect(() => {
    const t = setInterval(() => {
      const v = voiceRef.current;
      const yourTurn = stateRef.current && stateRef.current.mode !== "done";
      if (handsFreeRef.current && yourTurn && v.sttSupported && !busy.current && !thinkingRef.current && !endingRef.current
          && !document.hidden && !v.listening && !v.speaking) {
        v.listen();
      } else if (v.listening) {
        v.keepAlive(); // listening on screen, but the browser stopped hearing: restart it
      }
    }, 2000);
    return () => clearInterval(t);
  }, []);

  // Timer
  useEffect(() => {
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Nova speaks integrity notices and technical issues
  const say = useCallback(
    (text: string, speak = true, kind = "integrity") => {
      const m: ChatMessage = { speaker: "AI", text, kind };
      if (speak) return speakLine(m);
      setMessages((prev) => [...prev, m]);
      setCaption(text);
    },
    [speakLine]
  );
  const lastNotice = useRef<Record<string, number>>({});
  const onNotice = useCallback(
    (n: Notice) => {
      if (Date.now() - (lastNotice.current[n.type] ?? 0) < 20000) return; // never nag about the same thing
      lastNotice.current[n.type] = Date.now();
      // Like a human evaluator: never talk over the candidate. Notices go to the transcript quietly,
      // so the microphone keeps hearing the answer and the caption keeps showing Nova's question.
      setMessages((prev) => [...prev, { speaker: "AI", text: n.text, kind: n.type === "FACE_MISSING" ? "nudge" : "integrity" }]);
    },
    []
  );

  const [away, setAway] = useState(false);
  const accommodated = session?.monitoring_mode === "accommodated";
  const monitoring = useProctoring({
    sessionId: id,
    active: !!chatState && chatState.mode !== "done" && !ending,
    // Camera and microphone start only after consent to full monitoring is confirmed
    accommodated: !(session?.consent_given && session.monitoring_mode === "full"),
    novaSpeaking: voice.speaking,
    onNotice,
    onLeave: () => {
      setAway(true);
      voice.stopListening(false);
      voice.stopSpeaking();
      say("Please return to the interview screen right now. If you stay away for more than 3 seconds, marks will be deducted.");
    },
    onReturn: async (seconds, penalised) => {
      setAway(false);
      voice.stopSpeaking();
      await say(
        penalised
          ? `You were away for ${seconds} seconds, so marks were deducted. The reason will be shown in your report. Let's continue.`
          : "Thanks for coming back quickly. Please stay on this screen. Let's continue."
      );
      if (handsFreeRef.current && !busy.current && stateRef.current?.mode !== "done") voice.listen();
    },
  });
  const { videoRef, live, metrics, liveScore } = monitoring.face;

  endRef.current = () => endInterview();
  async function endInterview() {
    if (stopped.current) return;
    // Stop at once: Nova stops mid word, nothing queued is said, the mic turns off
    stopped.current = true;
    endingRef.current = true;
    busy.current = false;
    setEnding(true);
    setThinking(false);
    voice.stopListening(false);
    voice.stopSpeaking();
    setCaption("");
    try {
      await interviewApi.finish(id, metrics);
      sessionStorage.removeItem(faceReferenceKey(id)); // the face reference never leaves this browser
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
      setFinished(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end the interview.");
      stopped.current = false;
      setEnding(false);
    }
  }

  function toggleMic() {
    if (voice.listening) {
      voice.stopListening(true);
    } else {
      voice.stopSpeaking();
      voice.listen();
    }
  }

  const mood: NovaMood = thinking ? "thinking" : voice.speaking ? "speaking" : voice.listening ? "listening" : "idle";
  const done = chatState?.mode === "done";
  const progress = chatState ? (done ? chatState.total : chatState.question_index) : 0;
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  const status =
    mood === "speaking" ? "Speaking" : mood === "thinking" ? "Thinking" : mood === "listening" ? "Listening to you" : done ? "Interview complete" : "Your turn";

  return (
    <main id="main" className="flex min-h-screen flex-col bg-canvas lg:h-screen">
      {ending && (
        <div role="status" aria-live="polite" className="auth-fade fixed inset-0 z-[60] flex items-center justify-center bg-canvas/90 p-6 backdrop-blur-2xl">
          <div className="card card-glow flex w-full max-w-md flex-col items-center gap-5 px-8 py-10 text-center">
            <div className="relative">
              <div className="pointer-events-none absolute inset-0 scale-125 rounded-full bg-accent/20 blur-3xl" aria-hidden="true" />
              <NovaAvatar mood={finished ? "idle" : "thinking"} size={140} />
            </div>
            {finished ? (
              <div key="done" className="auth-fade flex flex-col items-center gap-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-ink">
                  <Check size={20} weight="bold" />
                </span>
                <p className="heading-5 mt-2">You have completed the interview</p>
                <p className="max-w-xs body-6 text-muted">
                  Thanks for your time{user?.full_name ? `, ${user.full_name.split(" ")[0]}` : ""}. Best of luck!
                </p>
                <Button size="lg" className="mt-4 w-full shadow-[0_10px_30px_-10px_rgba(184,243,107,0.6)]" onClick={() => router.push(`/report/${id}`)}>
                  See report
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <p className="heading-5">Interview ended</p>
                <p className="body-6 text-muted">Saving your answers…</p>
                <span className="mt-3 h-6 w-6 animate-spin rounded-full border-2 border-white/15 border-t-accent" aria-hidden="true" />
              </div>
            )}
          </div>
        </div>
      )}
      {away && (
        <div role="alert" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-canvas/95 p-6 text-center backdrop-blur-2xl">
          <p className="heading-5 text-warn">Return to the interview</p>
          <p className="body-6 text-muted">Leaving this screen for more than 3 seconds deducts marks.</p>
        </div>
      )}
      {monitoring.fullscreenLost && !away && !done && (
        <div role="alert" className="fixed inset-x-0 top-4 z-40 mx-auto flex w-fit items-center gap-4 rounded-2xl border border-warn/40 bg-surface-2 px-4 py-2 shadow-lg">
          <p className="body-5 text-white">Full screen keeps the interview fair. Please return to it.</p>
          <Button size="sm" onClick={() => enterFullscreen()}>
            <ArrowsOut size={16} /> Full screen
          </Button>
        </div>
      )}
      {/* Top bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line px-4 py-2">
        <div className="flex items-center gap-4">
          <Logo href="/dashboard" />
          {session && (
            <span className="hidden caption-1 text-muted md:inline">
              {session.topic} · {session.difficulty}
            </span>
          )}
        </div>

        {chatState && (
          <div className="flex items-center gap-2" aria-label={`Question ${Math.min(progress + 1, chatState.total)} of ${chatState.total}`}>
            {Array.from({ length: chatState.total }).map((_, i) => (
              <span
                key={i}
                className={`h-1.5 w-8 rounded-full transition duration-500 ease-out ${
                  i < progress ? "bg-accent" : i === progress && !done ? "bg-white" : "bg-surface-3"
                }`}
              />
            ))}
            <span className="ml-2 caption-4 text-muted">
              {done ? "All done" : `Q${progress + 1} of ${chatState.total}`}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <span className="flex items-center gap-2 rounded-lg border border-line px-3 py-1 caption-3 tabular-nums">
            <span className="h-2 w-2 rounded-full bg-danger" /> {mm}:{ss}
          </span>
          <Button variant={done ? "primary" : "danger"} size="sm" onClick={endInterview} disabled={ending}>
            <PhoneDisconnect size={16} />
            {ending ? "Preparing report" : done ? "End and see report" : "End interview"}
          </Button>
        </div>
      </header>

      <div className="grid flex-1 grid-cols-1 gap-4 p-4 lg:min-h-0 lg:grid-cols-3">
        {/* Stage */}
        <section className="flex flex-col gap-4 lg:col-span-2 lg:min-h-0">
          {/* The candidate fills the stage like a video call; Nova sits in the top right corner */}
          <div className="relative min-h-[420px] flex-1 overflow-hidden rounded-3xl border border-line bg-surface-1">
            <div className="absolute inset-0">
              {accommodated ? (
                <div className="flex h-full items-center justify-center p-6">
                  <p className="max-w-sm text-center caption-2 text-muted">
                    Accessible mode: camera and microphone are off. A recruiter reviews this interview.
                  </p>
                </div>
              ) : (
                <CameraTile videoRef={videoRef} live={live} metrics={metrics} liveScore={liveScore} fill />
              )}
            </div>

            {/* Nova, picture in picture */}
            <div className="absolute right-4 top-4 z-10 flex w-40 flex-col items-center gap-2 rounded-2xl border border-line bg-black/60 p-3 backdrop-blur-md sm:w-48">
              <NovaAvatar mood={mood} size={130} />
              <div className="flex flex-col items-center gap-1">
                <span className="caption-2 text-white">Nova · AI interviewer</span>
                <span className={`chip ${mood === "listening" ? "border-accent/60 text-accent" : ""}`}>{status}</span>
              </div>
            </div>

            {/* Live captions over the video, like call captions: whoever is talking right now */}
            <div className="absolute inset-x-0 bottom-14 z-10 flex flex-col items-center gap-2 px-4">
              <div
                className="flex min-h-[64px] w-full max-w-2xl flex-col items-center gap-1 rounded-2xl bg-black/75 px-4 py-2 text-center shadow-lg backdrop-blur-md"
                aria-live="polite"
              >
                {voice.interim && !voice.speaking ? (
                  <>
                    <span className="caption-3 text-accent">You</span>
                    <p className="body-2 text-white">{captionTail(voice.interim)}</p>
                  </>
                ) : (
                  <>
                    <span className="caption-3 text-muted">Nova</span>
                    <p className="body-2 text-white">{caption ? captionTail(caption) : "Connecting you to Nova"}</p>
                  </>
                )}
              </div>
              {handsFree && voice.sttSupported && !done && (
                <p className="max-w-2xl rounded-lg bg-black/50 px-2 py-1 text-center caption-5 text-white/70">
                  Talk any time, even while Nova is speaking. You can also say &ldquo;repeat&rdquo;, &ldquo;hint&rdquo;, &ldquo;skip&rdquo;, &ldquo;stop&rdquo;, &ldquo;mute&rdquo; or &ldquo;end interview&rdquo;.
                </p>
              )}
            </div>
          </div>

          <MonitorStrip face={live} audio={monitoring.audio} browser={monitoring.browser} accommodated={accommodated} />

          {/* Controls */}
          <div className="card flex flex-wrap items-center justify-center gap-2 p-2">
            <button
              onClick={toggleMic}
              disabled={!voice.sttSupported || done || thinking}
              aria-pressed={voice.listening}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 button-md transition duration-300 ease-out active:scale-[0.98] disabled:opacity-40 ${
                voice.listening ? "bg-accent text-accent-ink" : "bg-surface-3 text-white hover:bg-line"
              }`}
            >
              {voice.listening ? <Microphone size={18} weight="fill" /> : <MicrophoneSlash size={18} />}
              {voice.listening ? "Listening · tap to send" : "Tap to answer"}
            </button>
            <IconAction label="Repeat" onClick={() => send("Can you repeat the question?")} disabled={done || thinking}>
              <ArrowClockwise size={18} />
            </IconAction>
            <IconAction label="Hint" onClick={() => send("Can I get a hint?")} disabled={done || thinking}>
              <Lightbulb size={18} />
            </IconAction>
            <IconAction label="Skip" onClick={() => send("I'd like to skip this one.")} disabled={done || thinking}>
              <SkipForward size={18} />
            </IconAction>
            <IconAction label={typing ? "Hide keyboard" : "Type instead"} onClick={() => setTyping((t) => !t)}>
              <Keyboard size={18} />
            </IconAction>
            <IconAction label={voice.muted ? "Unmute Nova" : "Mute Nova"} onClick={() => voice.setMuted(!voice.muted)}>
              {voice.muted ? <SpeakerSlash size={18} /> : <SpeakerHigh size={18} />}
            </IconAction>
            <label className="ml-2 flex cursor-pointer items-center gap-2 caption-4 text-muted">
              <input
                type="checkbox"
                checked={handsFree}
                onChange={(e) => setHandsFree(e.target.checked)}
                className="h-4 w-4 accent-[#B8F36B]"
              />
              Hands free
            </label>
          </div>
        </section>

        {/* Transcript */}
        <aside className="card flex min-h-[420px] flex-col lg:min-h-0" aria-label="Interview transcript">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="title-4">Live transcript</p>
            <span className="caption-5 text-muted">Video and audio stay on your device</span>
          </div>
          <div className="flex-1 overflow-y-auto">
            <ChatPanel
              messages={messages}
              thinking={thinking}
              interim={voice.interim}
              userInitial={(user?.full_name || "Y").charAt(0).toUpperCase()}
            />
          </div>

          {error && <p className="mx-4 mb-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 caption-2 text-danger">{error}</p>}
          {!voice.sttSupported && (
            <p className="mx-4 mb-2 caption-2 text-warn">Voice input needs Chrome or Edge. You can type your answers below.</p>
          )}

          {(typing || !voice.sttSupported) && !done && (
            <form
              className="flex gap-2 border-t border-line p-2"
              onSubmit={(e) => {
                e.preventDefault();
                send(draft);
              }}
            >
              <label htmlFor="answer" className="sr-only">Your answer</label>
              <textarea
                id="answer"
                data-no-paste
                value={draft}
                onChange={(e) => {
                  monitoring.onTyped(e.target.value.length - draft.length);
                  setDraft(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(draft);
                  }
                }}
                rows={2}
                placeholder="Type your answer and press Enter"
                className="flex-1 resize-none rounded-xl border border-line bg-surface-2 px-3 py-2 body-6 placeholder:text-faint focus:border-accent focus:outline-none"
              />
              <Button type="submit" disabled={!draft.trim() || thinking} aria-label="Send answer">
                <PaperPlaneRight size={18} weight="fill" />
              </Button>
            </form>
          )}
        </aside>
      </div>
    </main>
  );
}

function IconAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      className="flex items-center gap-2 rounded-xl px-3 py-2 button-sm text-muted transition duration-300 ease-out hover:bg-surface-3 hover:text-white active:scale-[0.98] disabled:opacity-40"
    >
      {children}
      <span className="hidden xl:inline">{label}</span>
    </button>
  );
}
