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
 */

const MODEL_URL = "/models"; // copied from @vladmandic/face-api/model, works offline
const SAMPLE_MS = 1000;

export interface LiveFace {
  ready: boolean;
  error: string;
  faceVisible: boolean;
  lookingAtScreen: boolean;
  missingStreak: number; // consecutive samples with no face
}

export function useFaceMonitor(enabled = true) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const counts = useRef({ total: 0, present: 0, eye: 0, calm: 0 });
  const [live, setLive] = useState<LiveFace>({ ready: false, error: "", faceVisible: false, lookingAtScreen: false, missingStreak: 0 });
  const [metrics, setMetrics] = useState<FacialMetrics>({ face_presence_pct: 0, eye_contact_pct: 0, engagement_pct: 0, total_samples: 0 });

  useEffect(() => {
    if (!enabled) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    let missing = 0;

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
          const det = await faceapi.detectSingleFace(video, options).withFaceLandmarks(true).withFaceExpressions();

          const c = counts.current;
          c.total += 1;
          let looking = false;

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
            looking = Math.abs(yaw) < 0.22 && pitch > 0.2 && pitch < 1.1;
            if (looking) c.eye += 1;

            const e = det.expressions;
            if (e.neutral + e.happy + e.surprised * 0.5 > 0.6) c.calm += 1;
          } else {
            missing += 1;
          }

          setLive({ ready: true, error: "", faceVisible: !!det, lookingAtScreen: looking, missingStreak: missing });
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
