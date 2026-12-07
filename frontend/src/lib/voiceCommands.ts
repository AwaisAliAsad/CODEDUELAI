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
const stem = (w: string) => w.replace(/'s$|s$/, "").slice(0, 5); // "caching" ~ "cache", "systems" ~ "system"

/**
 * Did the microphone hear the candidate, or only Nova's own voice coming out of the speakers?
 * Speech recognition picks up the speakers too, and mishears some of Nova's words, so heard
 * words are compared loosely with everything Nova said recently. Only clear speech of the
 * candidate's own counts: at least 4 new words making up most of what was heard, or a short
 * "stop" / "wait" that Nova did not say herself.
 */
export function isCandidateSpeech(heard: string, novaLines: string): boolean {
  const h = words(heard);
  if (!h.length) return false;
  const nova = new Set(words(novaLines).map(stem));
  const own = h.filter((w) => !nova.has(stem(w)) && w.length > 1);
  if (h.length <= 3 && own.some((w) => /^(stop|wait|sorry|excuse)$/.test(w))) return true;
  return own.length >= 4 && own.length / h.length >= 0.6;
}

/** The last few words of a line, sized for a caption bar (like call captions). */
export function captionTail(text: string, maxWords = 18): string {
  const w = text.trim().split(/\s+/).filter(Boolean);
  return w.length <= maxWords ? w.join(" ") : `… ${w.slice(-maxWords).join(" ")}`;
}
