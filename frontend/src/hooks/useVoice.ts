"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { interviewApi } from "@/lib/api";
import { getVoiceChoice } from "@/lib/voicePref";
import { CaptionFn, enableCloudVoice, loadVoice, prefetchNova, revealWords, speakNova, stopNova, voiceReady, waitForVoice } from "@/lib/nova";
import { endOfTurnMs } from "@/lib/turnTaking";
import { isCandidateSpeech } from "@/lib/voiceCommands";
import { AnswerRecorder, isEcho, pickTranscript } from "@/lib/whisper";

const WHISPER_TIMEOUT_MS = 2500;
const WHISPER_MIN_WORDS = 5; // "repeat", "skip", "I don't know": the browser's text is right and faster

/**
 * Voice for the live interview.
 *   speak()  Nova talks with the OpenAI voice (when the server has a key) or the
 *            Kokoro neural voice (lib/nova.ts); otherwise the browser's text to speech.
 *            onCaption gets the words spoken so far, so captions never run ahead of the voice.
 *   listen() the candidate talks; we show live words and send the answer
 *            automatically once they have clearly finished (see endOfTurnMs)
 *
 * The microphone may stay on while Nova talks (hands free). Words that are only
 * Nova's own voice coming back through the speakers are ignored; real speech from
 * the candidate calls onInterrupt, Nova stops, and their words become the answer.
 */

const ECHO_TAIL_MS = 1500;
const VOICE_LOAD_WAIT_MS = 12_000;

/** Longest a line may take before Nova is stopped, so she can never stay "speaking" forever. */
const lineLimitMs = (text: string) => 12_000 + text.split(/\s+/).length * 700;

/** speakNova, but stopped after `ms`: the line counts as said and the interview moves on. */
async function withLimit(p: Promise<string>, ms: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<string>((resolve) => {
    timer = setTimeout(() => {
      console.warn("Nova's voice took too long, moving on");
      stopNova();
      resolve("");
    }, ms);
  });
  try {
    return await Promise.race([p, limit]);
  } finally {
    clearTimeout(timer);
  }
} // Kokoro is cached after the first visit, so this is usually short
const PREFERRED_VOICES = ["Samantha", "Google UK English Female", "Microsoft Aria", "Microsoft Jenny", "Karen", "Zira", "Google US English"];

// Minimal typing for the Web Speech API (not in TypeScript's DOM lib)
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onsoundstart?: (() => void) | null;
}

/** Chrome's recognition can go quiet without ending (no results, no errors): restart it after this. */
const RECOGNITION_STALE_MS = 15_000;

/**
 * Backup turn taking from the microphone level. If the candidate clearly spoke and then paused,
 * but the browser's recognition wrote nothing down, the recording goes to Whisper instead.
 * This keeps the interview moving even when Chrome's speech recognition silently stops.
 */
const VAD_TICK_MS = 100;
const VAD_SPEECH_MS = 700;   // at least this much voice...
const VAD_PAUSE_MS = 1800;   // ...then this much quiet ends the turn
const RESCUE_TIMEOUT_MS = 9000;

function getRecognitionClass(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as (new () => SpeechRecognitionLike) | null;
}

export function useVoice(onAnswer: (text: string) => void, onInterrupt?: () => void) {
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [muted, setMuted] = useState(false);
  const [sttSupported, setSttSupported] = useState(true);

  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const finalText = useRef("");
  const interimRef = useRef("");
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wantListening = useRef(false);
  const onAnswerRef = useRef(onAnswer);
  const onInterruptRef = useRef(onInterrupt);
  onInterruptRef.current = onInterrupt;
  const speakingRef = useRef(false);
  const novaLine = useRef(""); // what Nova said recently, to recognise her echo
  const lastLines = useRef<string[]>([]);
  const guardUntil = useRef(0); // recognition lags: echo can arrive a moment after Nova stops
  const ignoreBefore = useRef(0); // recognition results before this index were heard while Nova talked
  const resultCount = useRef(0);
  const mutedRef = useRef(muted);
  const recorder = useRef<AnswerRecorder | null>(null); // Whisper: set when the server can transcribe
  const speakTurn = useRef(0); // bumped by stopSpeaking, so a line still waiting to start is dropped
  const transcribing = useRef(false); // an answer is with Whisper: do not start a new one yet
  const lastAlive = useRef(0); // last sign of life from the speech recognition
  const vad = useRef({ speech: 0, quiet: 0, floor: 0.01 });
  onAnswerRef.current = onAnswer;
  mutedRef.current = muted;

  // Pick a natural English voice once the browser has loaded its voices
  useEffect(() => {
    // Natural voice: the server's OpenAI voice if it has one, else download Kokoro in the background
    interviewApi
      .aiStatus()
      .then((s) => {
        // One voice for the whole interview: the candidate's choice. A studio voice is used only if
        // it can last the whole interview; otherwise (or if they chose one) the Kokoro voice in the browser.
        const choice = getVoiceChoice();
        if ((s.voice === "cloud" || s.voice === "openai") && choice?.family !== "device") enableCloudVoice();
        else loadVoice();
        if (s.stt === "whisper") {
          const r = new AnswerRecorder();
          r.open().then((ok) => {
            if (!ok) return;
            recorder.current = r;
            if (wantListening.current) r.restart();
          });
        }
      })
      .catch(() => loadVoice());
    setSttSupported(!!getRecognitionClass());
    if (!("speechSynthesis" in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
      voiceRef.current = PREFERRED_VOICES.map((n) => voices.find((v) => v.name.includes(n))).find(Boolean) || voices[0] || null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
    return () => {
      recorder.current?.close();
      window.speechSynthesis.cancel();
    };
  }, []);

  const setTalking = (on: boolean, text = "") => {
    speakingRef.current = on;
    // Echo is compared with what Nova is saying now (and the line before), not her whole history:
    // a real answer reuses many words of the question, and must not be mistaken for her echo
    if (on) {
      lastLines.current = [...lastLines.current.slice(-1), text];
      novaLine.current = lastLines.current.join(" ");
    }
    else guardUntil.current = Date.now() + ECHO_TAIL_MS;
    setSpeaking(on);
  };

  const speak = useCallback(async (line: string, onCaption?: CaptionFn): Promise<void> => {
    let text = line;
    let before = ""; // already spoken by the natural voice, kept at the start of the caption
    const myTurn = speakTurn.current;
    if (text && !mutedRef.current) await waitForVoice(VOICE_LOAD_WAIT_MS); // one voice from the first line on
    if (myTurn !== speakTurn.current) return; // stopped while waiting
    if (text && !mutedRef.current && voiceReady()) {
      setTalking(true, text);
      const rest = await withLimit(speakNova(text, onCaption), lineLimitMs(text));
      setTalking(false);
      if (!rest) return;
      if (rest !== text) {
        before = text.slice(0, Math.max(0, text.length - rest.length)).trim();
        text = rest;
      }
      // The natural voice dropped out for good: say the rest with Kokoro if it is ready by now
      if (voiceReady()) {
        const show = onCaption;
        const caption: CaptionFn | undefined = show && ((s) => show(`${before} ${s}`.trim()));
        setTalking(true, line);
        const left = await withLimit(speakNova(text, caption), lineLimitMs(text));
        setTalking(false);
        if (!left) return;
      }
    }
    const fullCaption = onCaption;
    onCaption = fullCaption && ((s) => fullCaption(`${before} ${s}`.trim()));
    return new Promise((resolve) => {
      if (!text || mutedRef.current || !("speechSynthesis" in window)) {
        onCaption?.(text);
        resolve();
        return;
      }
      const synth = window.speechSynthesis;
      const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
      let finished = false;
      let spoken = "";
      let stopReveal = () => {};
      const done = () => {
        if (finished) return;
        finished = true;
        stopReveal();
        onCaption?.(text);
        setTalking(false);
        resolve();
      };
      // Safety net: some browsers never fire onend
      const fallback = setTimeout(done, text.split(" ").length * 480 + 3000);

      setTalking(true, text);
      sentences.forEach((sentence, i) => {
        const u = new SpeechSynthesisUtterance(sentence.trim());
        if (voiceRef.current) u.voice = voiceRef.current;
        u.lang = "en-US";
        u.rate = 1.02;
        u.pitch = 1.05;
        u.onstart = () => {
          // Caption this sentence word by word while it is spoken
          stopReveal();
          const before = spoken;
          spoken = `${spoken} ${sentence.trim()}`.trim();
          stopReveal = revealWords(before, sentence.trim(), sentence.split(/\s+/).length * 370, onCaption);
        };
        if (i === sentences.length - 1) {
          u.onend = () => {
            clearTimeout(fallback);
            done();
          };
        }
        u.onerror = () => {
          clearTimeout(fallback);
          done();
        };
        synth.speak(u);
      });
    });
  }, []);

  const stopSpeaking = useCallback(() => {
    speakTurn.current++;
    stopNova();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setTalking(false);
  }, []);

  /** Forget everything heard so far (Nova's echo while she was talking). */
  const resetHeard = useCallback(() => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    ignoreBefore.current = resultCount.current;
    finalText.current = "";
    interimRef.current = "";
    setInterim("");
    recorder.current?.restart();
  }, []);

  const deliver = useCallback(() => {
    const text = `${finalText.current} ${interimRef.current}`.trim();
    wantListening.current = false;
    recRef.current?.stop();
    setListening(false);
    setInterim("");
    finalText.current = "";
    interimRef.current = "";
    const r = recorder.current;
    const nova = novaLine.current;
    // Only Nova's own voice coming back through the speakers: not an answer
    const echo = isEcho(text, nova);
    if (!text || echo) {
      r?.drop();
      return;
    }
    if (!r || text.split(/\s+/).length < WHISPER_MIN_WORDS) {
      r?.drop();
      onAnswerRef.current(text);
      return;
    }
    // Whisper writes the final text; the browser's text is the fallback if it is slow or fails
    const hint = novaLine.current;
    transcribing.current = true;
    setInterim(text); // keep their words on screen while Whisper works
    r.finish()
      .then((audio) =>
        audio
          ? Promise.race([
              interviewApi.transcribe(audio, hint),
              new Promise<string>((_, no) => setTimeout(() => no(new Error("slow")), WHISPER_TIMEOUT_MS)),
            ])
          : null
      )
      .catch(() => null)
      .then((heard) => {
        transcribing.current = false;
        setInterim("");
        onAnswerRef.current(pickTranscript(text, heard, nova));
      });
  }, []);

  const listen = useCallback(() => {
    const Rec = getRecognitionClass();
    if (!Rec || wantListening.current || transcribing.current) return;
    finalText.current = "";
    interimRef.current = "";
    setInterim("");
    wantListening.current = true;

    ignoreBefore.current = 0;
    resultCount.current = 0;
    const rec = new Rec();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;

    const alive = () => (lastAlive.current = Date.now());
    rec.onstart = alive;
    rec.onaudiostart = alive;
    rec.onsoundstart = alive;
    rec.onresult = (e) => {
      alive();
      resultCount.current = e.results.length;
      let live = "";
      for (let i = Math.max(e.resultIndex, ignoreBefore.current); i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText.current = `${finalText.current} ${r[0].transcript}`.trim();
        else live += r[0].transcript;
      }
      interimRef.current = live;
      let heard = `${finalText.current} ${live}`.trim();
      if (speakingRef.current || Date.now() < guardUntil.current) {
        // Nova is talking (or just was): only clear speech from the candidate counts
        if (!isCandidateSpeech(heard, novaLine.current)) return;
      }
      if (speakingRef.current) {
        // ...and it interrupts her
        stopNova();
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
        setTalking(false);
        onInterruptRef.current?.();
        // Keep only the phrase being spoken now; earlier results were Nova's echo
        const last = e.results.length - 1;
        ignoreBefore.current = last;
        finalText.current = e.results[last].isFinal ? e.results[last][0].transcript.trim() : "";
        live = e.results[last].isFinal ? "" : e.results[last][0].transcript;
        interimRef.current = live;
        heard = `${finalText.current} ${live}`.trim();
        ignoreBefore.current = last + (e.results[last].isFinal ? 1 : 0);
      }
      setInterim(heard);
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      silenceTimer.current = setTimeout(deliver, endOfTurnMs(heard, !live));
    };
    rec.onerror = (e) => {
      alive();
      if (e.error === "not-allowed") {
        wantListening.current = false;
        setSttSupported(false);
        setListening(false);
      }
    };
    // Chrome ends recognition on its own after a while; restart while we still want to listen
    rec.onend = () => {
      alive();
      // Words still in progress when Chrome stopped would be lost on restart: keep them
      if (interimRef.current) {
        finalText.current = `${finalText.current} ${interimRef.current}`.trim();
        interimRef.current = "";
      }
      if (wantListening.current) {
        ignoreBefore.current = 0; // a restarted recognition numbers its results from zero
        resultCount.current = 0;
        try {
          rec.start();
        } catch {
          // Could not restart: allow listen() to start a fresh recognition (the page's watchdog does that)
          wantListening.current = false;
          setListening(false);
        }
      }
    };

    recRef.current = rec;
    alive();
    try {
      rec.start();
      recorder.current?.restart();
      setListening(true);
    } catch {
      wantListening.current = false;
    }
  }, [deliver]);

  /** Stop listening. send=true submits what was heard so far. */
  const stopListening = useCallback(
    (send = true) => {
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      if (send) {
        deliver();
        return;
      }
      wantListening.current = false;
      recRef.current?.abort();
      recorder.current?.drop();
      setListening(false);
      setInterim("");
      finalText.current = "";
    },
    [deliver]
  );

  /**
   * Called every few seconds by the page. If the microphone says "listening" but the browser's
   * recognition has gone silent (it sometimes hangs after Nova's audio), start a fresh one.
   */
  const keepAlive = useCallback(() => {
    if (!wantListening.current || speakingRef.current || transcribing.current) return;
    if (Date.now() - lastAlive.current < RECOGNITION_STALE_MS) return;
    if (`${finalText.current} ${interimRef.current}`.trim()) return; // words waiting to be sent
    const old = recRef.current;
    if (old) {
      old.onend = null;
      old.onresult = null;
      old.onerror = null;
      try {
        old.abort();
      } catch {
        /* already gone */
      }
    }
    wantListening.current = false;
    console.warn("Speech recognition went quiet, restarting it");
    listen();
  }, [listen]);

  /** The browser heard nothing although the candidate spoke: send the recording to Whisper. */
  const rescue = useCallback(() => {
    const r = recorder.current;
    if (!r) return;
    console.warn("Speech recognition missed the answer, using the recording instead");
    const old = recRef.current;
    if (old) {
      old.onend = null;
      old.onresult = null;
      old.onerror = null;
      try {
        old.abort();
      } catch {
        /* already gone */
      }
    }
    wantListening.current = false;
    transcribing.current = true;
    setListening(false);
    setInterim("…");
    const hint = novaLine.current;
    r.finish()
      .then((audio) =>
        audio
          ? Promise.race([
              interviewApi.transcribe(audio, hint),
              new Promise<string>((_, no) => setTimeout(() => no(new Error("slow")), RESCUE_TIMEOUT_MS)),
            ])
          : ""
      )
      .catch(() => "")
      .then((heard) => {
        transcribing.current = false;
        setInterim("");
        const text = (heard || "").trim();
        if (text && !isEcho(text, hint)) onAnswerRef.current(text);
        // else: the page's watchdog starts listening again within 2 seconds
      });
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      const v = vad.current;
      const r = recorder.current;
      if (!r || !wantListening.current || speakingRef.current || transcribing.current || Date.now() < guardUntil.current) {
        v.speech = 0;
        v.quiet = 0;
        return;
      }
      const lvl = r.level();
      if (!lvl) return;
      // Track the room's background noise, and call it voice when clearly above it
      if (lvl < v.floor * 1.5) v.floor = v.floor * 0.95 + lvl * 0.05;
      const voiced = lvl > Math.max(0.02, v.floor * 3);
      if (voiced) {
        v.speech += VAD_TICK_MS;
        v.quiet = 0;
      } else if (v.speech) {
        v.quiet += VAD_TICK_MS;
      }
      if (v.speech >= VAD_SPEECH_MS && v.quiet >= VAD_PAUSE_MS) {
        const heard = `${finalText.current} ${interimRef.current}`.trim();
        v.speech = 0;
        v.quiet = 0;
        if (!heard) rescue(); // recognition wrote nothing for a whole spoken turn
      } else if (v.quiet >= VAD_PAUSE_MS) {
        v.speech = 0; // a short noise, not speech
        v.quiet = 0;
      }
    }, VAD_TICK_MS);
    return () => clearInterval(t);
  }, [rescue]);

  useEffect(() => () => {
    wantListening.current = false;
    recRef.current?.abort();
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
  }, []);

  const prefetch = useCallback((texts: string[]) => {
    if (!mutedRef.current) prefetchNova(texts);
  }, []);

  return { speak, prefetch, stopSpeaking, resetHeard, speaking, listen, keepAlive, stopListening, listening, interim, muted, setMuted, sttSupported };
}
