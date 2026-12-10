/**
 * The voice the candidate chose for Nova on the setup page (kept in this browser).
 * Once chosen, Nova uses only this voice for the whole interview.
 *
 *   studio  a server voice (Groq Orpheus or OpenAI): natural, but has a daily limit on free plans
 *   device  a Kokoro voice that runs in this browser: no limit, works offline once loaded
 */

const KEY = "codeduel_nova_voice";

export type VoiceFamily = "studio" | "device";
export interface VoiceChoice {
  family: VoiceFamily;
  id: string;
}

/** Kokoro voices served from public/voices. */
export const DEVICE_VOICES = [
  { id: "af_heart", name: "Heart", description: "Warm, female" },
  { id: "af_bella", name: "Bella", description: "Bright, female" },
  { id: "af_nicole", name: "Nicole", description: "Soft, female" },
  { id: "bf_emma", name: "Emma", description: "Clear, female" },
  { id: "am_michael", name: "Michael", description: "Friendly, male" },
  { id: "am_adam", name: "Adam", description: "Deep, male" },
  { id: "bm_george", name: "George", description: "Steady, male" },
];
export const DEFAULT_DEVICE_VOICE = "af_bella";

export function getVoiceChoice(): VoiceChoice | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  const [family, id] = raw.includes(":") ? raw.split(":", 2) : ["studio", raw]; // older saves were studio ids
  if ((family !== "studio" && family !== "device") || !id) return null;
  if (family === "device" && !DEVICE_VOICES.some((v) => v.id === id)) return null;
  return { family, id };
}

export function setVoiceChoice(choice: VoiceChoice) {
  localStorage.setItem(KEY, `${choice.family}:${choice.id}`);
}

/** The studio voice id to send to the server (null: the server's default). */
export function getVoicePref(): string | null {
  const c = getVoiceChoice();
  return c?.family === "studio" ? c.id : null;
}

/** The Kokoro voice to load in the browser. */
export function deviceVoice(): string {
  const c = getVoiceChoice();
  return c?.family === "device" ? c.id : DEFAULT_DEVICE_VOICE;
}
