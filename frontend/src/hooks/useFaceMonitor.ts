"use client";

import { useEffect, useRef, useState } from "react";
import type { FacialMetrics } from "@/lib/api";

/**
 * Camera + Face-API.js behaviour monitor. Runs fully in the browser,
 * only percentages are ever sent to the server (no video upload).
 *
 * Every second it takes one sample and checks:
 *   presence     is a face in frame?
 *   eye contact  does the head face the screen? (yaw from 68 landmarks)
 *   engagement   is the expression calm or positive (neutral / happy)?
 *
 * Anti cheating (sent to onSuspicion, the interview room logs it on the server):
 *   multiple_faces   more than one person in the camera for 2 seconds
 *   looking_away     head or eyes turned away from the screen for 3 seconds
 *                    while the face is still visible (reading notes, a phone, another screen)
 *   frequent_glances 5 or more quick glances away within 30 seconds
 * Eye direction is estimated from the darkest part of each eye (the pupil)
 * compared with the candidate's own normal position, learned in the first seconds.
 */

const MODEL_URL = "/models"; // copied from @vladmandic/face-api/model, works offline
const SAMPLE_MS = 1000;

const MULTI_FACE_SECONDS = 2;
const LOOK_AWAY_SECONDS = 3;
const GLANCE_LIMIT = 5;
const GLANCE_WINDOW_MS = 30_000;
const EYE_SHIFT_LIMIT = 0.16; // pupil moved this far (share of eye width) from its normal spot
const WARN_COOLDOWN_MS = 15_000;

export type Suspicion = "multiple_faces" | "looking_away" | "frequent_glances";

type Point = { x: number; y: number };

/** Horizontal pupil position inside one eye, 0 (left) to 1 (right), from the darkest pixels. */
function pupilPosition(video: HTMLVideoElement, eye: Point[], ctx: CanvasRenderingContext2D): number | null {
  const xs = eye.map((p) => p.x);
  const ys = eye.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys) - 2;
  const w = Math.round(Math.max(...xs) - x);
  const h = Math.round(Math.max(...ys) - y + 2);
  if (w < 10 || h < 4) return null; // face too far away to read the eyes
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.drawImage(video, x, y, w, h, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray: number[] = [];
  for (let i = 0; i < data.length; i += 4) gray.push(data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11);
  const min = Math.min(...gray);
  const mean = gray.reduce((a, b) => a + b, 0) / gray.length;
  const cut = min + (mean - min) * 0.35;
  let sum = 0;
  let n = 0;
  gray.forEach((g, i) => {
    if (g <= cut) {
      sum += i % w;
      n += 1;
    }
  });
  return n ? sum / n / w : null;
}

export interface LiveFace {
  ready: boolean;
  error: string;
  faceVisible: boolean;
  lookingAtScreen: boolean;
  missingStreak: number; // consecutive samples with no face
  faceCount: number; // people in the camera
  eyesAway: boolean; // eyes turned to the side while the head faces the screen
}

export function useFaceMonitor(enabled = true, onSuspicion?: (kind: Suspicion) => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const suspicionRef = useRef(onSuspicion);
  suspicionRef.current = onSuspicion;
  const counts = useRef({ total: 0, present: 0, eye: 0, calm: 0 });
  const [live, setLive] = useState<LiveFace>({
    ready: false, error: "", faceVisible: false, lookingAtScreen: false, missingStreak: 0, faceCount: 0, eyesAway: false,
  });
  const [metrics, setMetrics] = useState<FacialMetrics>({ face_presence_pct: 0, eye_contact_pct: 0, engagement_pct: 0, total_samples: 0 });

  useEffect(() => {
    if (!enabled) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    let missing = 0;
    // anti cheating state
    let multiStreak = 0;
    let awayStreak = 0;
    let wasAway = false;
    let glances: number[] = [];
    const lastWarn: Record<Suspicion, number> = { multiple_faces: 0, looking_away: 0, frequent_glances: 0 };
    const baseline: number[] = []; // normal pupil position of this candidate
    const eyeCtx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

    const raise = (kind: Suspicion) => {
      if (Date.now() - lastWarn[kind] < WARN_COOLDOWN_MS) return;
      lastWarn[kind] = Date.now();
      suspicionRef.current?.(kind);
    };

    async function init() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
        if (cancelled) return;
        if (videoRef.current) videoRef.current.srcObject = stream;

        const faceapi = await import("@vladmandic/face-api");
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
          faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
        ]);
        if (cancelled) return;
        setLive((l) => ({ ...l, ready: true }));

        const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 });

        timer = setInterval(async () => {
          const video = videoRef.current;
          if (!video || video.readyState < 2) return;
          const all = await faceapi.detectAllFaces(video, options).withFaceLandmarks(true).withFaceExpressions();
          // The candidate is the biggest face; anyone else is an extra person
          const det = all.sort((a, b) => b.detection.box.area - a.detection.box.area)[0];
          const faceCount = all.length;

          const c = counts.current;
          c.total += 1;
          let looking = false;
          let eyesAway = false;

          if (det) {
            missing = 0;
            c.present += 1;

            // Head pose from landmarks: nose tip vs the middle of the two eyes
            const p = det.landmarks.positions;
            const avg = (from: number, to: number) => {
              const pts = p.slice(from, to + 1);
              return { x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length };
            };
            const leftEye = avg(36, 41);
            const rightEye = avg(42, 47);
            const nose = p[30];
            const eyeDist = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y) || 1;
            const yaw = (nose.x - (leftEye.x + rightEye.x) / 2) / eyeDist;
            const pitch = (nose.y - (leftEye.y + rightEye.y) / 2) / eyeDist;
            const headFacing = Math.abs(yaw) < 0.22 && pitch > 0.2 && pitch < 1.1;

            // Eye direction: compare the pupils with this candidate's normal position
            if (headFacing && eyeCtx) {
              const l = pupilPosition(video, p.slice(36, 42), eyeCtx);
              const r = pupilPosition(video, p.slice(42, 48), eyeCtx);
              if (l !== null && r !== null) {
                const gaze = (l + r) / 2;
                if (baseline.length < 8) baseline.push(gaze);
                else {
                  const normal = [...baseline].sort((a, b) => a - b)[4];
                  eyesAway = Math.abs(gaze - normal) > EYE_SHIFT_LIMIT;
                }
              }
            }
            looking = headFacing && !eyesAway;
            if (looking) c.eye += 1;

            const e = det.expressions;
            if (e.neutral + e.happy + e.surprised * 0.5 > 0.6) c.calm += 1;
          } else {
            missing += 1;
          }

          // More than one person in the camera
          multiStreak = faceCount > 1 ? multiStreak + 1 : 0;
          if (multiStreak >= MULTI_FACE_SECONDS) raise("multiple_faces"); // at most once per 15 s

          // Looking away while still in frame (reading from somewhere)
          const away = !!det && !looking;
          awayStreak = away ? awayStreak + 1 : 0;
          if (awayStreak === LOOK_AWAY_SECONDS) raise("looking_away");
          if (away && !wasAway) {
            const now = Date.now();
            glances = [...glances.filter((t) => now - t < GLANCE_WINDOW_MS), now];
            if (glances.length >= GLANCE_LIMIT) {
              glances = [];
              raise("frequent_glances");
            }
          }
          wasAway = away;

          setLive({ ready: true, error: "", faceVisible: !!det, lookingAtScreen: looking, missingStreak: missing, faceCount, eyesAway });
          setMetrics({
            face_presence_pct: Math.round((c.present / c.total) * 100),
            eye_contact_pct: Math.round((c.eye / c.total) * 100),
            engagement_pct: Math.round((c.calm / c.total) * 100),
            total_samples: c.total,
          });
        }, SAMPLE_MS);
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error && err.name === "NotAllowedError"
            ? "Camera permission was blocked. Allow camera access in the browser bar and reload."
            : "Camera is not available on this device.";
          setLive((l) => ({ ...l, error: msg }));
        }
      }
    }

    init();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [enabled]);

  /** Live behaviour score out of 100 using the rubric weights (20 / 15 / 15). */
  const liveScore = Math.round(
    (metrics.face_presence_pct * 20 + metrics.eye_contact_pct * 15 + metrics.engagement_pct * 15) / 50
  );

  return { videoRef, live, metrics, liveScore };
}
