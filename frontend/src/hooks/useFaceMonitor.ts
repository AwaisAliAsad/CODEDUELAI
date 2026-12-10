"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FacialMetrics } from "@/lib/api";
import {
  averageDescriptor, descriptorDistance, eyeAspectRatio, facesScreen, headPose, mouthOpenness, pupilPosition, stdev,
} from "@/lib/proctor/signals";
import { DetectorEvent, FaceRules, IdentityRule, IdentityStatus, StaticVideoRule } from "@/lib/proctor/detectors";

/**
 * Camera monitor (Face-API.js, runs only in the browser; no video is uploaded).
 *
 * Every 0.5 s it measures:
 *   behaviour   face presence, eye contact, composure  -> rubric percentages
 *   integrity   number of faces, head pose, pupil direction, mouth movement,
 *               face match with the start of the interview, blinking and motion
 * Integrity rules live in lib/proctor/detectors.ts; events go to `onEvent`.
 * The camera starts only when `enabled` is true, which happens after consent.
 */

const MODEL_URL = "/models";
const SAMPLE_MS = 500;
const FAST_SAMPLE_MS = 150; // during the lobby liveness check
const DESCRIPTOR_EVERY_MS = 5000;
const EYE_SHIFT_LIMIT = 0.16;

const MOUTH_HOLD_MS = 2500;

export interface LiveFace {
  ready: boolean;
  error: string;
  faceVisible: boolean;
  lookingAtScreen: boolean;
  missingStreak: number; // seconds with no face
  faceCount: number;
  eyesAway: boolean;
  identity: IdentityStatus | "off";
}

/** Latest raw signals, read by the audio monitor and the liveness check. */
export interface FaceSignals {
  facePresent: boolean;
  mouthMoving: boolean;
  yaw: number | null;
  ear: number | null;
}

interface Options {
  onEvent?: (e: DetectorEvent) => void;
  reference?: number[] | null; // face descriptor verified in the lobby
  onReference?: (descriptor: number[]) => void;
  identity?: boolean;
}

export function useFaceMonitor(enabled = true, options: Options = {}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const counts = useRef({ total: 0, present: 0, eye: 0, calm: 0 });
  const signalsRef = useRef<FaceSignals>({ facePresent: false, mouthMoving: false, yaw: null, ear: null });
  const fastRef = useRef(false);
  const optsRef = useRef(options);
  optsRef.current = options;

  const [live, setLive] = useState<LiveFace>({
    ready: false, error: "", faceVisible: false, lookingAtScreen: false, missingStreak: 0, faceCount: 0, eyesAway: false,
    identity: "off",
  });
  const [metrics, setMetrics] = useState<FacialMetrics>({ face_presence_pct: 0, eye_contact_pct: 0, engagement_pct: 0, total_samples: 0 });

  const setFastMode = useCallback((on: boolean) => {
    fastRef.current = on;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let missingSince: number | null = null;
    let lastDescriptorAt = 0;
    const mouth: number[] = [];
    let lastMouthMoveAt = -Infinity;
    const gazeBaseline: number[] = [];
    const faceRules = new FaceRules();
    const staticRule = new StaticVideoRule();
    const identity = new IdentityRule(descriptorDistance, averageDescriptor, optsRef.current.reference ?? null);
    const eyeCtx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const emit = (events: DetectorEvent[]) => events.forEach((e) => optsRef.current.onEvent?.(e));

    const fail = (message: string) => {
      setLive((l) => ({ ...l, error: message, faceVisible: false, faceCount: 0 }));
      // A camera problem is a technical issue, never cheating
      optsRef.current.onEvent?.({ type: "CAMERA_UNAVAILABLE", confidence: 1, evidence: { reason: message.slice(0, 120) } });
    };

    function eyePosition(video: HTMLVideoElement, eye: { x: number; y: number }[]): number | null {
      if (!eyeCtx) return null;
      const xs = eye.map((p) => p.x);
      const ys = eye.map((p) => p.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys) - 2;
      const w = Math.round(Math.max(...xs) - x);
      const h = Math.round(Math.max(...ys) - y + 2);
      if (w < 10 || h < 4) return null;
      eyeCtx.canvas.width = w;
      eyeCtx.canvas.height = h;
      eyeCtx.drawImage(video, x, y, w, h, 0, 0, w, h);
      const { data } = eyeCtx.getImageData(0, 0, w, h);
      const gray = new Array(w * h);
      for (let i = 0, j = 0; i < data.length; i += 4, j++) gray[j] = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      return pupilPosition(gray, w);
    }

    async function init() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
      } catch (err) {
        if (!cancelled) {
          fail(
            err instanceof Error && err.name === "NotAllowedError"
              ? "Camera permission was blocked. Allow camera access in the browser bar and reload."
              : "Camera is not available on this device."
          );
        }
        return;
      }
      if (cancelled) return;
      if (videoRef.current) videoRef.current.srcObject = stream;
      // Camera unplugged or permission revoked during the interview
      stream.getVideoTracks()[0]?.addEventListener("ended", () => fail("The camera stopped. Check that it is connected and allowed."));

      const faceapi = await import("@vladmandic/face-api");
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
        faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
        optsRef.current.identity !== false ? faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL) : Promise.resolve(),
      ]);
      if (cancelled) return;
      setLive((l) => ({ ...l, ready: true, identity: optsRef.current.identity === false ? "off" : identity.status }));
      const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 });

      const tick = async () => {
        if (cancelled) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2) {
          try {
            await sample(video);
          } catch {
            /* one bad frame: try again next tick */
          }
        }
        timer = setTimeout(tick, fastRef.current ? FAST_SAMPLE_MS : SAMPLE_MS);
      };

      async function sample(video: HTMLVideoElement) {
        const t = Date.now();
        const all = await faceapi.detectAllFaces(video, options).withFaceLandmarks(true).withFaceExpressions();
        const sorted = [...all].sort((a, b) => b.detection.box.area - a.detection.box.area);
        const det = sorted[0];
        const faceCount = sorted.length;

        const c = counts.current;
        c.total += 1;
        let looking = false;
        let eyesAway = false;
        let yaw: number | null = null;
        let ear: number | null = null;

        if (det) {
          missingSince = null;
          c.present += 1;
          const p = det.landmarks.positions;
          const pose = headPose(p);
          yaw = pose.yaw;
          ear = eyeAspectRatio(p);
          const headOk = facesScreen(pose);

          // Pupils compared with this candidate's own normal position
          if (headOk) {
            const l = eyePosition(video, p.slice(36, 42));
            const r = eyePosition(video, p.slice(42, 48));
            if (l !== null && r !== null) {
              const gaze = (l + r) / 2;
              if (gazeBaseline.length < 8) gazeBaseline.push(gaze);
              else eyesAway = Math.abs(gaze - [...gazeBaseline].sort((a, b) => a - b)[4]) > EYE_SHIFT_LIMIT;
            }
          }
          looking = headOk && !eyesAway;
          if (looking) c.eye += 1;

          const e = det.expressions;
          if (e.neutral + e.happy + e.surprised * 0.5 > 0.6) c.calm += 1;

          mouth.push(mouthOpenness(p));
          if (mouth.length > 4) mouth.shift();
          emit(staticRule.update(t, p[30], ear));

          // Identity: one descriptor every few seconds, only when one face is visible
          if (optsRef.current.identity !== false && faceCount === 1 && t - lastDescriptorAt > DESCRIPTOR_EVERY_MS) {
            lastDescriptorAt = t;
            const withDesc = await faceapi.detectSingleFace(video, options).withFaceLandmarks(true).withFaceDescriptor();
            if (withDesc) {
              const descriptor = Array.from(withDesc.descriptor);
              const hadReference = !!identity.reference;
              emit(identity.update(t, descriptor));
              if (!hadReference && identity.reference) optsRef.current.onReference?.(identity.reference);
            }
          }
        } else {
          missingSince ??= t;
          mouth.length = 0;
          emit(staticRule.update(t, null, null));
        }

        emit(faceRules.update({ t, faceCount, looking, secondFaceScore: sorted[1]?.detection.score }));

        // Lips are hard to read (beard, looking down at notes), so any movement counts for a couple of seconds
        if (mouth.length >= 3 && (stdev(mouth) > 0.02 || Math.max(...mouth) - Math.min(...mouth) > 0.06)) lastMouthMoveAt = t;
        const mouthMoving = t - lastMouthMoveAt < MOUTH_HOLD_MS;
        signalsRef.current = { facePresent: !!det, mouthMoving, yaw, ear };

        setLive({
          ready: true,
          error: "",
          faceVisible: !!det,
          lookingAtScreen: looking,
          missingStreak: missingSince ? Math.floor((t - missingSince) / 1000) : 0,
          faceCount,
          eyesAway,
          identity: optsRef.current.identity === false ? "off" : identity.status,
        });
        setMetrics({
          face_presence_pct: Math.round((c.present / c.total) * 100),
          eye_contact_pct: Math.round((c.eye / c.total) * 100),
          engagement_pct: Math.round((c.calm / c.total) * 100),
          total_samples: c.total,
        });
      }

      tick();
    }

    init();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [enabled]);

  /** Live behaviour score out of 100 using the rubric weights (20 / 15 / 15). */
  const liveScore = Math.round(
    (metrics.face_presence_pct * 20 + metrics.eye_contact_pct * 15 + metrics.engagement_pct * 15) / 50
  );

  return { videoRef, live, metrics, liveScore, signalsRef, setFastMode };
}
