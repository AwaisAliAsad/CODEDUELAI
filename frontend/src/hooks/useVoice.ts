"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { loadVoice, prefetchNova, speakNova, stopNova, voiceReady } from "@/lib/nova";
import { endOfTurnMs } from "@/lib/turnTaking";
import { isCandidateSpeech } from "@/lib/voiceCommands";

/**
 * Voice for the live interview.
 *   speak()  Nova talks with the Kokoro neural voice (lib/nova.ts).
 *            Until that voice has loaded, the browser's text to speech is used.
 *   listen() the candidate talks; we show live words and send the answer
 *            automatically once they have clearly finished (see endOfTurnMs)
 *
 * The microphone may stay on while Nova talks (hands free). Words that are only
 * Nova's own voice coming back through the speakers are ignored; real speech from
 * the candidate calls onInterrupt, Nova stops, and their words become the answer.
 */

const ECHO_TAIL_MS = 1500;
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
}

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
  const guardUntil = useRef(0); // recognition lags: echo can arrive a moment after Nova stops
  const ignoreBefore = useRef(0); // recognition results before this index were heard while Nova talked
  const resultCount = useRef(0);
  const mutedRef = useRef(muted);
  onAnswerRef.current = onAnswer;
  mutedRef.current = muted;

  // Pick a natural English voice once the browser has loaded its voices
  useEffect(() => {
    loadVoice(); // start downloading Nova's natural voice in the background
    setSttSupported(!!getRecognitionClass());
    if (!("speechSynthesis" in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
      voiceRef.current = PREFERRED_VOICES.map((n) => voices.find((v) => v.name.includes(n))).find(Boolean) || voices[0] || null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
    return () => {
      window.speechSynthesis.cancel();
    };
  }, []);

  const setTalking = (on: boolean, text = "") => {
    speakingRef.current = on;
    if (on) novaLine.current = `${novaLine.current} ${text}`.split(/\s+/).slice(-120).join(" ");
    else guardUntil.current = Date.now() + ECHO_TAIL_MS;
    setSpeaking(on);
  };

  const speak = useCallback(async (text: string): Promise<void> => {
    if (text && !mutedRef.current && voiceReady()) {
      setTalking(true, text);
      const ok = await speakNova(text);
      setTalking(false);
      if (ok) return;
    }
    return new Promise((resolve) => {
      if (!text || mutedRef.current || !("speechSynthesis" in window)) {
        resolve();
        return;
      }
      const synth = window.speechSynthesis;
      const sentences = text.match(/[^.!?]+[.!?]*/g) || [text];
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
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
  }, []);

  const deliver = useCallback(() => {
    const text = `${finalText.current} ${interimRef.current}`.trim();
    wantListening.current = false;
    recRef.current?.stop();
    setListening(false);
    setInterim("");
    finalText.current = "";
    interimRef.current = "";
    if (text) onAnswerRef.current(text);
  }, []);

  const listen = useCallback(() => {
    const Rec = getRecognitionClass();
    if (!Rec || wantListening.current) return;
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

    rec.onresult = (e) => {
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
      if (e.error === "not-allowed") {
        wantListening.current = false;
        setSttSupported(false);
        setListening(false);
      }
    };
    // Chrome ends recognition on its own after a while; restart while we still want to listen
    rec.onend = () => {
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
          setListening(false);
        }
      }
    };

    recRef.current = rec;
    try {
      rec.start();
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
      setListening(false);
      setInterim("");
      finalText.current = "";
    },
    [deliver]
  );

  useEffect(() => () => {
    wantListening.current = false;
    recRef.current?.abort();
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
  }, []);

  const prefetch = useCallback((texts: string[]) => {
    if (!mutedRef.current) prefetchNova(texts);
  }, []);

  return { speak, prefetch, stopSpeaking, resetHeard, speaking, listen, stopListening, listening, interim, muted, setMuted, sttSupported };
}
