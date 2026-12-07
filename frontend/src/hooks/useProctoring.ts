"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { interviewApi, IntegrityEventIn, Severity } from "@/lib/api";
import { DetectorEvent, TypingRule } from "@/lib/proctor/detectors";
import { useFaceMonitor } from "./useFaceMonitor";
import { useAudioMonitor } from "./useAudioMonitor";
import { useBrowserMonitor } from "./useBrowserMonitor";

/**
 * Brings the camera, microphone and browser monitors together for the live interview.
 *
 *  - Every detector event goes to the server (POST /events), which owns the
 *    catalog, confidence caps, deduplication, deductions and risk score.
 *  - A heartbeat every 5 s feeds the recruiter's live status view.
 *  - Nova tells the candidate what was noticed, in neutral words. A warning is
 *    never an accusation: the recruiter reviews every event before any decision.
 *
 * In accommodated mode (accessibility need or broken hardware, chosen at consent)
 * the camera and microphone are never started.
 */

const HEARTBEAT_MS = 5000;
export const faceReferenceKey = (id: string) => `codeduel-face-ref-${id}`;

/** What Nova says for each event. Tab and window switches have their own flow. */
const NOTICE: Record<string, string> = {
  FACE_MISSING: "I can't see you right now. Could you move back into the frame?",
  MULTIPLE_FACES: "I can see more than one person in the camera. Please make sure you are taking this interview alone.",
  LOOKING_AWAY: "It looks like your eyes are away from the screen for a while. Please keep your attention on the interview.",
  FREQUENT_GLANCES: "You keep glancing away from the screen. Please look at the interview while you answer.",
  IDENTITY_MISMATCH: "The person on camera looks different from the start of the interview. Please make sure only you are in front of the camera.",
  STATIC_VIDEO_SUSPECTED: "Your camera picture seems frozen. Please check that your live camera is selected.",
  BACKGROUND_SPEECH: "I can hear speech nearby. If you can, please move somewhere quiet.",
  SECOND_VOICE: "I can hear another voice. Please make sure nobody is helping you during the interview.",
  FULLSCREEN_EXIT: "You left full screen. Please return to full screen to continue.",
  DUPLICATE_SESSION: "This interview is open in another tab. Please close the other tab.",
  COPY_ATTEMPT: "Copying content is not allowed in this interview.",
  PASTE_ATTEMPT: "Pasting an answer is not allowed. Please answer in your own words.",
  SCREENSHOT_ATTEMPT: "Screenshots are not allowed in this interview.",
  DEVTOOLS_ATTEMPT: "Developer tools are not allowed in this interview.",
  CAMERA_UNAVAILABLE: "Your camera stopped working. This is recorded as a technical issue, not as cheating. Please reconnect it if you can.",
  MICROPHONE_UNAVAILABLE: "Your microphone stopped working. This is recorded as a technical issue, not as cheating. You can type your answers.",
};

/** Weak or technical signals that are logged without interrupting the candidate. */
const SILENT = new Set(["UNUSUAL_TYPING", "MONITORING_ERROR", "TAB_SWITCH", "WINDOW_FOCUS_LOST"]);

export interface Notice {
  type: string;
  text: string;
  penalty: number;
  severity?: Severity;
}

interface Options {
  sessionId: string;
  active: boolean; // interview in progress and not ending
  accommodated: boolean;
  novaSpeaking: boolean;
  onNotice: (n: Notice) => void;
  onLeave: () => void;
  onReturn: (secondsAway: number, penalised: boolean) => void;
}

export function useProctoring({ sessionId, active, accommodated, novaSpeaking, onNotice, onLeave, onReturn }: Options) {
  const activeRef = useRef(active);
  activeRef.current = active;
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  const queue = useRef<IntegrityEventIn[]>([]);
  const [fullscreenLost, setFullscreenLost] = useState(false);

  const [reference] = useState<number[] | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(sessionStorage.getItem(faceReferenceKey(sessionId)) || "null");
    } catch {
      return null;
    }
  });

  const report = useCallback(
    async (e: DetectorEvent) => {
      const technical = e.type.endsWith("_UNAVAILABLE");
      if (!activeRef.current && !technical) return;
      const body: IntegrityEventIn = { event_type: e.type, duration_ms: e.durationMs ?? 0, confidence: e.confidence, evidence: e.evidence ?? {} };
      let penalty = 0;
      let severity: Severity | undefined;
      let merged = false;
      try {
        const res = await interviewApi.event(sessionId, body);
        penalty = res.penalty ?? 0;
        severity = res.severity;
        merged = !!res.merged;
      } catch {
        queue.current.push(body); // network blip: retried with the next heartbeat
      }
      if (SILENT.has(e.type) || merged || !NOTICE[e.type]) return;
      const cost = penalty > 0 ? ` ${penalty} marks were deducted and the reason is in your report.` : "";
      noticeRef.current({ type: e.type, text: NOTICE[e.type] + cost, penalty, severity });
    },
    [sessionId]
  );

  const face = useFaceMonitor(!accommodated, {
    onEvent: report,
    reference,
    onReference: (d) => sessionStorage.setItem(faceReferenceKey(sessionId), JSON.stringify(d)),
  });
  const novaFlag = useRef(false);
  novaFlag.current = novaSpeaking;
  const audio = useAudioMonitor(!accommodated, face.signalsRef, novaFlag, report);

  const browser = useBrowserMonitor(sessionId, active, {
    onEvent: report,
    onLeave,
    onReturn,
    onFullscreenExit: () => setFullscreenLost(true),
  });
  useEffect(() => {
    if (browser.fullscreen) setFullscreenLost(false);
  }, [browser.fullscreen]);

  // Typing speed on the answer box (weak signal, logged only)
  const typingRule = useRef(new TypingRule());
  const onTyped = useCallback(
    (added: number) => typingRule.current.update(Date.now(), added).forEach(report),
    [report]
  );

  // Heartbeat for the recruiter's live view
  const latest = useRef({ face, audio, browser });
  latest.current = { face, audio, browser };
  useEffect(() => {
    if (!active) return;
    const beat = async () => {
      const { face: f, audio: a, browser: b } = latest.current;
      try {
        await interviewApi.heartbeat(sessionId, {
          camera: accommodated ? "accommodated" : f.live.error ? "error" : f.live.ready ? "on" : "off",
          face_present: f.live.faceVisible,
          face_count: f.live.faceCount,
          looking_at_screen: f.live.lookingAtScreen,
          microphone: accommodated ? "accommodated" : a.status,
          speech: a.speech,
          visible: b.visible,
          focused: b.focused,
          fullscreen: b.fullscreen,
          identity: f.live.identity,
          behaviour_score: f.liveScore,
        });
        const pending = queue.current.splice(0);
        for (const body of pending) await interviewApi.event(sessionId, body).catch(() => queue.current.push(body));
      } catch {
        /* offline: the recruiter view shows the session as offline */
      }
    };
    beat();
    const t = setInterval(beat, HEARTBEAT_MS);
    return () => clearInterval(t);
  }, [active, accommodated, sessionId]);

  return { face, audio, browser, onTyped, fullscreenLost };
}
