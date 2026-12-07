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
  // Spoken words go through heardRef (call commands first), and talking over Nova stops her
  const voice = useVoice(
    (text) => heardRef.current(text),
    () => {
      interrupted.current = true;
    }
  );

  // Captions: Nova's line appears word by word while she speaks, like call captions
  const [shownWords, setShownWords] = useState(0);
  useEffect(() => {
    const total = caption.split(/\s+/).filter(Boolean).length;
    if (!voice.speaking) {
      setShownWords(total);
      return;
    }
    setShownWords(1);
    const t = setInterval(() => setShownWords((n) => (n >= total ? n : n + 1)), 330);
    return () => clearInterval(t);
  }, [caption, voice.speaking]);

  // Show Nova's messages one by one: typing dots, then the bubble, then her voice
  const playAi = useCallback(
    async (aiMessages: ChatMessage[]) => {
      busy.current = true;
      interrupted.current = false;
      voice.prefetch(aiMessages.map((m) => m.text)); // prepare every line now, so there is no gap between them
      // Hands free: the microphone stays on while Nova talks, so the candidate can cut in like on a call
      if (handsFreeRef.current && stateRef.current?.mode !== "done") voice.listen();
      for (let i = 0; i < aiMessages.length; i++) {
        const m = aiMessages[i];
        setThinking(false);
        if (interrupted.current) {
          setMessages((prev) => [...prev, m]); // still in the transcript, just not read out
          continue;
        }
        if (i > 0) await wait(250); // a natural breath between sentences, not a fake typing delay
        setMessages((prev) => [...prev, m]);
        setCaption(m.text);
        await voice.speak(m.text);
      }
      busy.current = false;
      if (!interrupted.current) voice.resetHeard(); // what the mic heard so far was Nova herself
      if (handsFreeRef.current && stateRef.current?.mode !== "done") voice.listen();
    },
    [voice]
  );

  const applyState = (s: ChatState) => {
    stateRef.current = s;
    setChatState(s);
  };

  // Candidate answer -> backend (RAG evaluation) -> Nova's reply
  const send = useCallback(
    async (text: string) => {
      const answer = text.trim();
      if (!answer || stateRef.current?.mode === "done") return;
      voice.stopSpeaking();
      voice.stopListening(false);
      setDraft("");
      setError("");
      setMessages((prev) => [...prev, { speaker: "You", text: answer, kind: "answer" }]);
      setThinking(true);
      try {
        const turn = await interviewApi.chat(id, answer);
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
      const command = localCommand(text, confirmingEnd.current);
      const resume = () => {
        if (handsFreeRef.current && stateRef.current?.mode !== "done") voice.listen();
      };
      const reply = async (line: string) => {
        setMessages((prev) => [...prev, { speaker: "You", text, kind: "command" }, { speaker: "AI", text: line, kind: "ack" }]);
        setCaption(line);
        await voice.speak(line);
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
    [send, voice]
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

  // Timer
  useEffect(() => {
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Nova speaks integrity notices and technical issues
  const say = useCallback(
    (text: string, speak = true, kind = "integrity") => {
      const m: ChatMessage = { speaker: "AI", text, kind };
      setMessages((prev) => [...prev, m]);
      setCaption(text);
      if (speak) return voice.speak(text);
    },
    [voice]
  );
  const lastNotice = useRef<Record<string, number>>({});
  const onNotice = useCallback(
    (n: Notice) => {
      if (Date.now() - (lastNotice.current[n.type] ?? 0) < 20000) return; // never nag about the same thing
      lastNotice.current[n.type] = Date.now();
      // Speak only when it will not cut into the candidate's answer or Nova's own question
      say(n.text, !busy.current && !voice.listening && !voice.speaking, n.type === "FACE_MISSING" ? "nudge" : "integrity");
    },
    [say, voice]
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
    setEnding(true);
    voice.stopListening(false);
    voice.stopSpeaking();
    try {
      await interviewApi.finish(id, metrics);
      sessionStorage.removeItem(faceReferenceKey(id)); // the face reference never leaves this browser
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
      router.push(`/report/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end the interview.");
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
          <div className="relative flex flex-1 flex-col items-center justify-center gap-4 rounded-3xl border border-line bg-surface-1 px-4 py-8">
            <div className="absolute left-4 top-4 flex flex-col items-start gap-2">
              <span className="title-4">Nova · AI interviewer</span>
              <span className={`chip ${mood === "listening" ? "border-accent/60 text-accent" : ""}`}>{status}</span>
            </div>

            <div className="mt-8 sm:mt-0">
              <NovaAvatar mood={mood} size={240} />
            </div>

            {/* Live captions, like a video call: whoever is talking right now */}
            <div className="flex min-h-[72px] w-full max-w-xl flex-col items-center gap-1 rounded-2xl bg-black/40 px-4 py-2 text-center" aria-live="polite">
              {voice.interim && !voice.speaking ? (
                <>
                  <span className="caption-3 text-accent">You</span>
                  <p className="body-2 text-white">{captionTail(voice.interim)}</p>
                </>
              ) : (
                <>
                  <span className="caption-3 text-muted">Nova</span>
                  <p className="body-2 text-white">
                    {caption ? captionTail(caption.split(/\s+/).slice(0, Math.max(shownWords, 1)).join(" ")) : "Connecting you to Nova"}
                  </p>
                </>
              )}
            </div>
            {handsFree && voice.sttSupported && !done && (
              <p className="max-w-xl text-center caption-5 text-faint">
                Talk any time, even while Nova is speaking. You can also say &ldquo;repeat&rdquo;, &ldquo;hint&rdquo;, &ldquo;skip&rdquo;, &ldquo;stop&rdquo;, &ldquo;mute&rdquo; or &ldquo;end interview&rdquo;.
              </p>
            )}

            {/* Candidate camera, picture in picture (top right) */}
            <div className="w-full max-w-xs sm:absolute sm:right-4 sm:top-4 sm:w-44">
              {accommodated ? (
                <p className="rounded-2xl border border-line bg-surface-2 p-3 caption-5 text-muted">
                  Accessible mode: camera and microphone are off. A recruiter reviews this interview.
                </p>
              ) : (
                <CameraTile videoRef={videoRef} live={live} metrics={metrics} liveScore={liveScore} compact />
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
