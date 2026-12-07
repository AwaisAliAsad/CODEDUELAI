/**
 * Hands free control of the interview. Pure functions, unit tested in tests/voiceCommands.test.ts.
 *
 * Commands that change the conversation (repeat, hint, skip, "let me think") go to Nova
 * as normal messages, because the backend already understands them. The ones below are
 * handled in the browser: they control the call itself.
 */

export type LocalCommand = "end" | "stop" | "mute" | "unmute" | "yes" | "no";

const POLITE = String.raw`(?:(?:ok(?:ay)?|nova|please|can you|could you|i want to|i'?d like to|let'?s|just)[ ,]+)*`;
const TAIL = String.raw`(?:[ ,]+(?:please|now|nova|now please))*\W*$`;

const COMMANDS: [LocalCommand, RegExp][] = [
  ["end", new RegExp(`^${POLITE}(?:end|finish|stop|close|wrap up)(?: the| this| my)? (?:interview|call|session)${TAIL}`, "i")],
  ["stop", new RegExp(`^${POLITE}(?:stop|stop talking|be quiet|quiet|hold on nova|pause)${TAIL}`, "i")],
  ["mute", new RegExp(`^${POLITE}(?:mute|mute (?:yourself|nova|the voice|your voice))${TAIL}`, "i")],
  ["unmute", new RegExp(`^${POLITE}(?:unmute|unmute (?:yourself|nova|the voice|your voice)|turn (?:the |your )?voice (?:back )?on|speak again)${TAIL}`, "i")],
];
const YES = /^(yes|yeah|yep|sure|correct|confirm|yes please|yes end it|do it|ok(ay)?)\W*$/i;
const NO = /^(no|nope|not yet|cancel|continue|no thanks|keep going|don'?t)\W*$/i;

/** A command for the call itself, or null if this is part of the conversation. */
export function localCommand(text: string, confirming = false): LocalCommand | null {
  const t = text.trim().toLowerCase().replace(/[.!?]+$/, "");
  if (!t || t.split(/\s+/).length > 8) return null; // answers are never commands
  if (confirming) {
    if (YES.test(t)) return "yes";
    if (NO.test(t)) return "no";
  }
  for (const [name, pattern] of COMMANDS) if (pattern.test(t)) return name;
  return null;
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9']+/g) ?? [];

/**
 * Did the microphone hear the candidate, or only Nova's own voice coming out of the speakers?
 * Speech recognition picks up the speakers too, so heard words that are mostly in Nova's
 * current line are treated as echo. A command word ("stop", "wait") always counts.
 */
export function isCandidateSpeech(heard: string, novaLine: string): boolean {
  const h = words(heard);
  if (!h.length) return false;
  const nova = new Set(words(novaLine));
  const own = h.filter((w) => !nova.has(w));
  if (h.length <= 3 && /\b(stop|wait|sorry|excuse me|hold on|sorry nova)\b/i.test(heard) && own.length > 0) return true;
  return own.length >= 3 && own.length / h.length >= 0.5;
}

/** The last few words of a line, sized for a caption bar (like call captions). */
export function captionTail(text: string, maxWords = 18): string {
  const w = text.trim().split(/\s+/).filter(Boolean);
  return w.length <= maxWords ? w.join(" ") : `… ${w.slice(-maxWords).join(" ")}`;
}
