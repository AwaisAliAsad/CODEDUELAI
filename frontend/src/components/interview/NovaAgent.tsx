"use client";

import { useEffect, useRef, useState } from "react";
import NovaAvatar, { NovaMood } from "./NovaAvatar";
import { mountAvatar, setMood, unmountAvatar } from "@/lib/nova";

/**
 * Nova as a live 3D video agent (TalkingHead): she blinks, moves her head,
 * keeps eye contact and moves her lips in sync with her voice.
 * While the 3D model loads, or if the browser cannot show it, the 2D avatar is shown.
 */
export default function NovaAgent({ mood = "idle", className = "" }: { mood?: NovaMood; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let alive = true;
    if (!ref.current) return;
    mountAvatar(ref.current).then((ok) => alive && setState(ok ? "ready" : "failed"));
    return () => {
      alive = false;
      unmountAvatar();
    };
  }, []);

  useEffect(() => {
    if (state === "ready") setMood(mood === "thinking" ? "neutral" : "happy");
  }, [mood, state]);

  return (
    <div className={`relative overflow-hidden rounded-2xl bg-surface-2 ${className}`}>
      <div ref={ref} className={`absolute inset-0 transition duration-500 ease-out ${state === "ready" ? "opacity-100" : "opacity-0"}`} />
      {state !== "ready" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
          <NovaAvatar mood={mood} size={180} />
          {state === "loading" && <span className="chip">Loading Nova in 3D</span>}
        </div>
      )}
    </div>
  );
}
