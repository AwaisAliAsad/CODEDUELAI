"use client";

import { MutableRefObject, useEffect, useRef, useState } from "react";
import { pitchHz, rms } from "@/lib/proctor/signals";
import { AudioRule, DetectorEvent, SpeechStatus } from "@/lib/proctor/detectors";
import type { FaceSignals } from "./useFaceMonitor";

/**
 * Microphone monitor. Runs only in the browser: no audio is recorded or uploaded.
 *
 * Ten times a second it measures loudness and voice pitch (voice activity
 * detection) and compares it with the camera: speech while the candidate's lips
 * are not moving is reported as BACKGROUND_SPEECH, or SECOND_VOICE when the
 * pitch is clearly different from the candidate's own voice.
 * Nova's own voice is ignored. Words, accent and speaking style are never analysed.
 *
 * Note: a browser cannot reliably tell synthesised or prerecorded audio apart from
 * a real voice. Speech without matching lip movement is the signal used instead.
 */

const FRAME_MS = 100;

export interface LiveAudio {
  status: "off" | "on" | "error";
  error: string;
  speech: SpeechStatus;
  level: number; // 0 to 1, for a small meter
}

export function useAudioMonitor(
  enabled: boolean,
  face: MutableRefObject<FaceSignals>,
  novaSpeaking: MutableRefObject<boolean>,
  onEvent?: (e: DetectorEvent) => void
) {
  const [live, setLive] = useState<LiveAudio>({ status: "off", error: "", speech: "unknown", level: 0 });
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const rule = new AudioRule();

    const fail = (message: string) => {
      setLive({ status: "error", error: message, speech: "unknown", level: 0 });
      onEventRef.current?.({ type: "MICROPHONE_UNAVAILABLE", confidence: 1, evidence: { reason: message.slice(0, 120) } });
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
          video: false,
        });
      } catch (err) {
        if (!cancelled) {
          fail(err instanceof Error && err.name === "NotAllowedError" ? "Microphone permission was blocked." : "Microphone is not available.");
        }
        return;
      }
      if (cancelled) return;
      stream.getAudioTracks()[0]?.addEventListener("ended", () => fail("The microphone stopped."));

      ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const frame = new Float32Array(analyser.fftSize);
      setLive((l) => ({ ...l, status: "on" }));

      timer = setInterval(() => {
        if (!ctx) return;
        if (ctx.state === "suspended") ctx.resume().catch(() => undefined);
        analyser.getFloatTimeDomainData(frame);
        const level = rms(frame);
        const pitch = level > 0.008 ? pitchHz(frame, ctx.sampleRate) : 0;
        const events = rule.update({
          t: Date.now(),
          rms: level,
          pitch,
          novaSpeaking: novaSpeaking.current,
          facePresent: face.current.facePresent,
          mouthMoving: face.current.mouthMoving,
        });
        events.forEach((e) => onEventRef.current?.(e));
        setLive({ status: "on", error: "", speech: rule.status, level: Math.min(1, level * 8) });
      }, FRAME_MS);
    })();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => undefined);
    };
  }, [enabled, face, novaSpeaking]);

  return live;
}
