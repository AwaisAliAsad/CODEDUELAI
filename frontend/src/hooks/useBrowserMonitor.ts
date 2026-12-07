"use client";

import { useEffect, useRef, useState } from "react";
import { GUARD_EVENT, GuardDetail } from "@/components/ContentGuard";
import type { DetectorEvent } from "@/lib/proctor/detectors";

/**
 * Browser activity monitor for the live interview. Uses only standard events:
 * visibilitychange, blur and focus, fullscreenchange, plus a BroadcastChannel
 * to notice the same interview open in two tabs. Copy, paste, screenshot and
 * developer tool attempts come from ContentGuard.
 *
 * A web page cannot see other apps or other tabs, cannot read what is on the
 * screen and cannot detect every external AI tool. This monitor does not try to.
 *
 * Leaving the tab or window: Nova asks the candidate to return at once. After
 * GRACE_MS the event is sent and the server deducts marks.
 */

export const GRACE_MS = 3000;

export interface LiveBrowser {
  visible: boolean;
  focused: boolean;
  fullscreen: boolean;
  away: boolean;
}

interface Handlers {
  onEvent: (e: DetectorEvent) => void;
  onLeave: () => void;
  onReturn: (secondsAway: number, penalised: boolean) => void;
  onFullscreenExit: () => void;
}

export function useBrowserMonitor(sessionId: string, enabled: boolean, handlers: Handlers) {
  const h = useRef(handlers);
  h.current = handlers;
  const [live, setLive] = useState<LiveBrowser>({ visible: true, focused: true, fullscreen: false, away: false });

  useEffect(() => {
    if (!enabled) return;
    let awaySince = 0;
    let awayType: "TAB_SWITCH" | "WINDOW_FOCUS_LOST" = "WINDOW_FOCUS_LOST";
    let sent = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let wasFullscreen = !!document.fullscreenElement;

    const snapshot = (away: boolean) =>
      setLive({ visible: !document.hidden, focused: document.hasFocus(), fullscreen: !!document.fullscreenElement, away });

    const leave = (type: "TAB_SWITCH" | "WINDOW_FOCUS_LOST") => {
      if (type === "TAB_SWITCH") awayType = "TAB_SWITCH"; // hiding the tab is stronger than losing focus
      snapshot(true);
      if (awaySince) return; // blur and visibilitychange both fire for one switch
      awaySince = Date.now();
      awayType = type;
      sent = false;
      h.current.onLeave();
      timer = setTimeout(() => {
        sent = true;
        h.current.onEvent({ type: awayType, confidence: 0.95, durationMs: GRACE_MS, evidence: { still_away: true } });
      }, GRACE_MS);
    };

    const back = () => {
      snapshot(false);
      if (!awaySince || document.hidden || !document.hasFocus()) return;
      const away = Date.now() - awaySince;
      awaySince = 0;
      if (timer) clearTimeout(timer);
      // Back within the grace period: recorded as a warning only
      if (!sent) h.current.onEvent({ type: awayType, confidence: 0.95, durationMs: away });
      h.current.onReturn(Math.round(away / 100) / 10, sent);
    };

    const onVisibility = () => (document.hidden ? leave("TAB_SWITCH") : back());
    const onBlur = () => leave("WINDOW_FOCUS_LOST");
    const onFullscreen = () => {
      snapshot(!!awaySince);
      if (document.fullscreenElement) {
        wasFullscreen = true;
      } else if (wasFullscreen) {
        h.current.onEvent({ type: "FULLSCREEN_EXIT", confidence: 0.9 });
        h.current.onFullscreenExit();
      }
    };
    const onGuard = (e: Event) => {
      const { kind, chars } = (e as CustomEvent<GuardDetail>).detail;
      h.current.onEvent({ type: GUARD_EVENT[kind], confidence: 0.9, evidence: chars ? { chars } : {} });
    };

    // Same interview open twice
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(`codeduel-interview-${sessionId}`) : null;
    if (channel) {
      channel.onmessage = (m) => {
        if (m.data === "hello") channel.postMessage("here");
        if (m.data === "hello" || m.data === "here") {
          h.current.onEvent({ type: "DUPLICATE_SESSION", confidence: 0.9 });
        }
      };
      channel.postMessage("hello");
    }

    snapshot(false);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", back);
    window.addEventListener("codeduel:integrity", onGuard);
    return () => {
      if (timer) clearTimeout(timer);
      channel?.close();
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", back);
      window.removeEventListener("codeduel:integrity", onGuard);
    };
  }, [sessionId, enabled]);

  return live;
}

export async function enterFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    return true;
  } catch {
    return false; // some browsers or settings do not allow it; never treated as cheating
  }
}
