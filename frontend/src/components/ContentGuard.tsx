"use client";

import { useEffect, useState } from "react";
import { ShieldWarning } from "@phosphor-icons/react";

/**
 * Anti cheating guard for the whole site.
 *
 * Blocks: text selection, copy, cut, right click, dragging, print, save page,
 * view source, developer tools shortcuts and the Print Screen key.
 * Paste is blocked inside any element marked data-no-paste (the interview answer box).
 *
 * A browser cannot fully stop an operating system screenshot tool, so the guard
 * deters it (clears the clipboard and hides the page for a moment) and reports it.
 * Every attempt is sent as a "codeduel:integrity" event. The interview room listens
 * for it and logs it on the server, where the penalty is decided.
 */

export type GuardKind = "copy" | "paste" | "screenshot" | "devtools";

/** Event types sent to the server (see backend services/integrity/catalog.py). */
export const GUARD_EVENT: Record<GuardKind, string> = {
  copy: "COPY_ATTEMPT",
  paste: "PASTE_ATTEMPT",
  screenshot: "SCREENSHOT_ATTEMPT",
  devtools: "DEVTOOLS_ATTEMPT",
};

export interface GuardDetail {
  kind: GuardKind;
  chars?: number; // size of a blocked paste
}

export function emitIntegrity(kind: GuardKind, chars?: number) {
  window.dispatchEvent(new CustomEvent<GuardDetail>("codeduel:integrity", { detail: { kind, chars } }));
}

const isEditable = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.closest("input, textarea, [contenteditable='true']") !== null);

const MESSAGES: Record<GuardKind, string> = {
  copy: "Copying is disabled on CodeDuel AI.",
  paste: "Pasting is disabled. Answer in your own words.",
  screenshot: "Screenshots are not allowed. This attempt is recorded.",
  devtools: "Developer tools are disabled during practice.",
};

export default function ContentGuard() {
  const [notice, setNotice] = useState<GuardKind | null>(null);
  const [shield, setShield] = useState(false);

  useEffect(() => {
    document.body.classList.add("no-copy");
    let timer: ReturnType<typeof setTimeout>;

    const flag = (kind: GuardKind, chars?: number) => {
      emitIntegrity(kind, chars);
      setNotice(kind);
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), 3000);
    };

    const hideBriefly = () => {
      setShield(true);
      setTimeout(() => setShield(false), 1500);
      navigator.clipboard?.writeText("").catch(() => undefined); // wipe a Print Screen capture
    };

    const onCopy = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return; // copying your own typing is fine
      e.preventDefault();
      flag("copy");
    };
    const onPaste = (e: ClipboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("[data-no-paste]")) {
        e.preventDefault();
        flag("paste", e.clipboardData?.getData("text").length ?? 0);
      }
    };
    const block = (e: Event) => {
      if (!isEditable(e.target)) e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (key === "printscreen" || (e.metaKey && e.shiftKey && ["3", "4", "5", "s"].includes(key))) {
        e.preventDefault();
        hideBriefly();
        flag("screenshot");
        return;
      }
      if (key === "f12" || (mod && e.shiftKey && ["i", "j", "c"].includes(key)) || (mod && e.altKey && ["i", "j", "c"].includes(key)) || (mod && key === "u")) {
        e.preventDefault();
        flag("devtools");
        return;
      }
      if (mod && (key === "p" || key === "s")) {
        e.preventDefault();
        flag(key === "p" ? "screenshot" : "copy");
        return;
      }
      if (mod && (key === "c" || key === "x") && !isEditable(e.target)) {
        e.preventDefault();
        flag("copy");
      }
    };
    // Windows sends Print Screen only on key up
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen") {
        hideBriefly();
        flag("screenshot");
      }
    };

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    document.addEventListener("contextmenu", block);
    document.addEventListener("dragstart", block);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    return () => {
      clearTimeout(timer);
      document.body.classList.remove("no-copy");
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("dragstart", block);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  return (
    <>
      {shield && <div className="fixed inset-0 z-[100] bg-canvas" aria-hidden="true" />}
      {notice && (
        <div role="alert" className="fixed bottom-6 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-2 rounded-xl border border-warn/40 bg-surface-2 px-4 py-3 shadow-lg">
          <ShieldWarning size={20} className="text-warn" />
          <p className="body-5 text-white">{MESSAGES[notice]}</p>
        </div>
      )}
    </>
  );
}
