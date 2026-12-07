"use client";

import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/api";
import NovaAvatar from "./NovaAvatar";

interface Props {
  messages: ChatMessage[];
  thinking: boolean;
  interim: string;
  userInitial: string;
}

const KIND_LABEL: Record<string, string> = {
  question: "Question",
  followup: "Follow up",
  weak_concept: "Weak concept",
  integrity: "Integrity",
  hint: "Hint",
  nudge: "Camera",
  verify: "Quick check",
};

/** Live transcript, styled like a messaging app. */
export default function ChatPanel({ messages, thinking, interim, userInitial }: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, thinking, interim]);

  return (
    <div className="flex flex-col gap-3 p-4" aria-live="polite">
      {messages.map((m, i) =>
        m.speaker === "AI" ? (
          <div key={i} className="flex items-end gap-2">
            <div className="shrink-0 overflow-hidden rounded-full">
              <NovaAvatar size={28} />
            </div>
            <div
              className={`max-w-[85%] rounded-2xl rounded-bl-md border px-3 py-2 ${
                m.kind === "weak_concept" || m.kind === "integrity" ? "border-warn/40 bg-warn/10" : "border-line bg-surface-2"
              }`}
            >
              {KIND_LABEL[m.kind] && (
                <p className={`caption-3 ${m.kind === "weak_concept" || m.kind === "integrity" ? "text-warn" : "text-accent"}`}>
                  {KIND_LABEL[m.kind]}
                  {m.concept && `: ${m.concept}`}
                </p>
              )}
              <p className="body-6 text-white">{m.text}</p>
            </div>
          </div>
        ) : (
          <div key={i} className="flex items-end justify-end gap-2">
            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-3 py-2">
              <p className="body-6 text-accent-ink">{m.text}</p>
            </div>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-3 caption-3">{userInitial}</span>
          </div>
        )
      )}

      {thinking && (
        <div className="flex items-end gap-2">
          <div className="shrink-0 overflow-hidden rounded-full">
            <NovaAvatar size={28} />
          </div>
          <div className="flex gap-1 rounded-2xl rounded-bl-md border border-line bg-surface-2 px-3 py-3" aria-label="Nova is typing">
            {[0, 1, 2].map((i) => (
              <span key={i} className="typing-dot h-1.5 w-1.5 rounded-full bg-muted" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </div>
        </div>
      )}

      {interim && (
        <div className="flex justify-end">
          <div className="max-w-[85%] rounded-2xl rounded-br-md border border-dashed border-accent/60 px-3 py-2">
            <p className="caption-3 text-accent">Listening</p>
            <p className="body-6 text-muted">{interim}</p>
          </div>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}
