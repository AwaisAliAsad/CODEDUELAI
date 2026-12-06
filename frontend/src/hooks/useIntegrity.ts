"use client";

import { useEffect, useRef } from "react";
import { interviewApi } from "@/lib/api";
import type { GuardKind } from "@/components/ContentGuard";

/**
 * Watches for cheating during the live interview and logs it on the server.
 *
 *   Tab or window switch: Nova asks the candidate to come back at once.
 *   If they are still away after GRACE_MS, marks are deducted (the server
 *   applies the penalty and the report shows the reason).
 *   Copy, paste, screenshot and developer tool attempts come from ContentGuard.
 */

export const GRACE_MS = 3000;

interface Handlers {
  onLeave: () => void; // Nova: "please return"
  onReturn: (secondsAway: number, penalised: boolean) => void;
  onGuard: (kind: GuardKind, penalty: number) => void;
}

export function useIntegrity(sessionId: string, enabled: boolean, handlers: Handlers) {
  const h = useRef(handlers);
  h.current = handlers;

  useEffect(() => {
    if (!enabled) return;
    let awaySince = 0;
    let penalised = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const leave = () => {
      if (awaySince) return; // blur and visibilitychange both fire on a tab switch
      awaySince = Date.now();
      penalised = false;
      h.current.onLeave();
      timer = setTimeout(() => {
        penalised = true;
        interviewApi.integrity(sessionId, "tab_switch", GRACE_MS).catch(() => undefined);
      }, GRACE_MS);
    };

    const back = () => {
      if (!awaySince || document.hidden) return;
      const away = Date.now() - awaySince;
      awaySince = 0;
      if (timer) clearTimeout(timer);
      // Came back in time: logged as a warning only (no penalty)
      if (!penalised) interviewApi.integrity(sessionId, "tab_switch", away).catch(() => undefined);
      h.current.onReturn(Math.round(away / 100) / 10, penalised);
    };

    const onVisibility = () => (document.hidden ? leave() : back());
    const onGuard = (e: Event) => {
      const kind = (e as CustomEvent<GuardKind>).detail;
      interviewApi
        .integrity(sessionId, kind)
        .then((r) => h.current.onGuard(kind, r.penalty))
        .catch(() => undefined);
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    window.addEventListener("codeduel:integrity", onGuard);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      window.removeEventListener("codeduel:integrity", onGuard);
    };
  }, [sessionId, enabled]);
}
