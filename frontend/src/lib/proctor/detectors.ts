/**
 * Integrity detection rules. Each rule receives measurements with a timestamp
 * and returns events when a pattern lasts long enough. Pure classes (no browser
 * APIs), so they are unit tested in tests/proctor.test.ts.
 *
 * Fairness: every rule needs the pattern to LAST (seconds, not one frame),
 * has a cooldown so one moment is not reported many times, and sends a
 * confidence that the server caps again. Looking away, background speech and
 * face mismatch are signals for review, not proof.
 */

import { median, stdev } from "./signals.ts";

export type Evidence = Record<string, number | string | boolean>;
export interface DetectorEvent {
  type: string;
  confidence: number;
  durationMs?: number;
  evidence?: Evidence;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Remembers when each event type was last sent. */
class Cooldown {
  last: Record<string, number> = {};
  ready(type: string, t: number, ms: number): boolean {
    if (t - (this.last[type] ?? -Infinity) < ms) return false;
    this.last[type] = t;
    return true;
  }
}

// ---------------------------------------------------------------- face presence, extra people, gaze

export interface FaceSample {
  t: number;
  faceCount: number;
  looking: boolean; // head and eyes towards the screen
  secondFaceScore?: number; // detector confidence of the second face
}

export const FACE_RULES = {
  missingMs: 5000,
  multiFaceMs: 2000,
  lookAwayMs: 3000,
  glanceLimit: 6,
  /** A glance counts only if the eyes stay off the screen this long: eye tracking flickers frame to frame. */
  glanceMinMs: 800,
  glanceWindowMs: 30_000,
  cooldownMs: 15_000,
};

export class FaceRules {
  cool = new Cooldown();
  missingSince: number | null = null;
  missingReported = false;
  multiSince: number | null = null;
  awaySince: number | null = null;
  awayReported = false;
  glanceCounted = false;
  glances: number[] = [];

  update(s: FaceSample): DetectorEvent[] {
    const out: DetectorEvent[] = [];
    const present = s.faceCount > 0;

    // Candidate left the camera frame
    if (!present) {
      this.missingSince ??= s.t;
      if (!this.missingReported && s.t - this.missingSince >= FACE_RULES.missingMs) {
        this.missingReported = true;
        out.push({ type: "FACE_MISSING", confidence: 0.85, durationMs: s.t - this.missingSince });
      }
    } else {
      this.missingSince = null;
      this.missingReported = false;
    }

    // More than one person
    if (s.faceCount > 1) {
      this.multiSince ??= s.t;
      if (s.t - this.multiSince >= FACE_RULES.multiFaceMs && this.cool.ready("MULTIPLE_FACES", s.t, FACE_RULES.cooldownMs)) {
        out.push({
          type: "MULTIPLE_FACES",
          confidence: round(s.secondFaceScore ?? 0.7),
          durationMs: s.t - this.multiSince,
          evidence: { faces: s.faceCount },
        });
      }
    } else {
      this.multiSince = null;
    }

    // Looking away while still in frame
    const away = present && !s.looking;
    if (away) {
      this.awaySince ??= s.t;
      if (!this.awayReported && s.t - this.awaySince >= FACE_RULES.lookAwayMs && this.cool.ready("LOOKING_AWAY", s.t, FACE_RULES.cooldownMs)) {
        this.awayReported = true;
        out.push({ type: "LOOKING_AWAY", confidence: 0.55, durationMs: s.t - this.awaySince });
      }
      if (!this.glanceCounted && s.t - this.awaySince >= FACE_RULES.glanceMinMs) {
        this.glanceCounted = true;
        this.glances = [...this.glances.filter((g) => s.t - g < FACE_RULES.glanceWindowMs), s.t];
        if (this.glances.length >= FACE_RULES.glanceLimit && this.cool.ready("FREQUENT_GLANCES", s.t, FACE_RULES.glanceWindowMs)) {
          out.push({ type: "FREQUENT_GLANCES", confidence: 0.5, evidence: { glances: this.glances.length, window_s: 30 } });
          this.glances = [];
        }
      }
    } else {
      this.awaySince = null;
      this.awayReported = false;
      this.glanceCounted = false;
    }
    return out;
  }
}

// ---------------------------------------------------------------- identity

export const IDENTITY_RULES = {
  referenceSamples: 5,
  mismatchDistance: 0.55, // face descriptor distance; same person usually below 0.5
  consecutive: 3,
  cooldownMs: 60_000,
};

export type IdentityStatus = "pending" | "verified" | "mismatch";

/**
 * Compares the face during the interview with the face verified at the start.
 * The reference stays in the browser; only the result and distances are sent.
 */
export class IdentityRule {
  reference: number[] | null;
  samples: number[][] = [];
  misses = 0;
  status: IdentityStatus = "pending";
  cool = new Cooldown();
  distance: (a: ArrayLike<number>, b: ArrayLike<number>) => number;
  average: (list: ArrayLike<number>[]) => number[];

  constructor(
    distance: (a: ArrayLike<number>, b: ArrayLike<number>) => number,
    average: (list: ArrayLike<number>[]) => number[],
    reference: number[] | null = null
  ) {
    this.distance = distance;
    this.average = average;
    this.reference = reference;
    if (reference) this.status = "verified";
  }

  update(t: number, descriptor: number[] | null): DetectorEvent[] {
    if (!descriptor) return [];
    if (!this.reference) {
      this.samples.push(descriptor);
      if (this.samples.length >= IDENTITY_RULES.referenceSamples) {
        this.reference = this.average(this.samples);
        this.status = "verified";
      }
      return [];
    }
    const d = this.distance(descriptor, this.reference);
    if (d > IDENTITY_RULES.mismatchDistance) {
      this.misses += 1;
      if (this.misses >= IDENTITY_RULES.consecutive) {
        this.status = "mismatch";
        if (this.cool.ready("IDENTITY_MISMATCH", t, IDENTITY_RULES.cooldownMs)) {
          return [{
            type: "IDENTITY_MISMATCH",
            confidence: round(Math.min(0.8, 0.4 + (d - IDENTITY_RULES.mismatchDistance) * 2)),
            evidence: { distance: round(d), threshold: IDENTITY_RULES.mismatchDistance, checks: this.misses },
          }];
        }
      }
    } else {
      this.misses = 0;
      this.status = "verified";
    }
    return [];
  }
}

// ---------------------------------------------------------------- passive liveness (still image or frozen video)

export const LIVENESS_RULES = { windowMs: 60_000, blinkEar: 0.2, minMotionPx: 0.6 };

export class StaticVideoRule {
  window: { t: number; x: number; y: number; blink: boolean }[] = [];
  cool = new Cooldown();

  update(t: number, nose: { x: number; y: number } | null, ear: number | null): DetectorEvent[] {
    if (!nose || ear === null) {
      this.window = [];
      return [];
    }
    this.window = [...this.window.filter((w) => t - w.t <= LIVENESS_RULES.windowMs), { t, x: nose.x, y: nose.y, blink: ear < LIVENESS_RULES.blinkEar }];
    const span = t - this.window[0].t;
    if (span < LIVENESS_RULES.windowMs * 0.95) return [];
    const motion = Math.max(stdev(this.window.map((w) => w.x)), stdev(this.window.map((w) => w.y)));
    const blinked = this.window.some((w) => w.blink);
    if (!blinked && motion < LIVENESS_RULES.minMotionPx && this.cool.ready("STATIC", t, 120_000)) {
      return [{ type: "STATIC_VIDEO_SUSPECTED", confidence: 0.5, durationMs: span, evidence: { motion_px: round(motion), blinks: 0 } }];
    }
    return [];
  }
}

/** Optional active liveness check in the lobby: turn left, turn right, blink. */
export class LivenessChallenge {
  left = false;
  right = false;
  blink = false;
  startedAt: number;
  timeoutMs: number;

  constructor(startedAt: number, timeoutMs = 20_000) {
    this.startedAt = startedAt;
    this.timeoutMs = timeoutMs;
  }

  update(t: number, yaw: number | null, ear: number | null): "running" | "passed" | "failed" {
    if (yaw !== null) {
      if (yaw < -0.25) this.left = true;
      if (yaw > 0.25) this.right = true;
    }
    if (ear !== null && ear < LIVENESS_RULES.blinkEar) this.blink = true;
    if (this.left && this.right && this.blink) return "passed";
    return t - this.startedAt > this.timeoutMs ? "failed" : "running";
  }
}

// ---------------------------------------------------------------- audio: speech that is not the candidate

export const AUDIO_RULES = {
  minRms: 0.012,
  noiseFactor: 3,
  otherSpeechMs: 1500,
  windowMs: 3000,
  novaTailMs: 1000, // ignore the room echo just after Nova stops speaking
  pitchDiff: 0.35,
  baselineMin: 10,
  cooldownMs: 20_000,
};

export interface AudioSample {
  t: number;
  rms: number;
  pitch: number; // Hz, 0 when not voiced
  novaSpeaking: boolean;
  facePresent: boolean;
  mouthMoving: boolean;
}

export type SpeechStatus = "silent" | "candidate" | "other" | "unknown";

/**
 * Speech heard while the candidate's lips are NOT moving is someone or something else.
 * Nothing is decided when the face is not visible (it cannot be attributed),
 * and speech content, accent or speaking style are never analysed.
 */
export class AudioRule {
  floor = 0.005;
  novaUntil = 0;
  other: number[] = []; // timestamps of frames with speech from someone else
  candidatePitch: number[] = [];
  status: SpeechStatus = "unknown";
  cool = new Cooldown();

  update(s: AudioSample): DetectorEvent[] {
    const speech = s.rms > Math.max(AUDIO_RULES.minRms, this.floor * AUDIO_RULES.noiseFactor) && s.pitch > 0;
    // Track background noise so a noisy room is not called speech. Learn only from
    // non speech frames, or a long answer would raise the floor until speech is missed.
    if (s.rms < this.floor) this.floor = this.floor * 0.9 + s.rms * 0.1;
    else if (!speech) this.floor = this.floor * 0.995 + s.rms * 0.005;

    if (s.novaSpeaking) this.novaUntil = s.t + AUDIO_RULES.novaTailMs;
    if (s.t < this.novaUntil) {
      this.status = "unknown";
      this.other = [];
      return [];
    }
    if (!speech) {
      this.status = "silent";
      return [];
    }
    if (!s.facePresent) {
      this.status = "unknown";
      return [];
    }
    if (s.mouthMoving) {
      this.status = "candidate";
      this.candidatePitch = [...this.candidatePitch.slice(-59), s.pitch];
      return [];
    }

    this.status = "other";
    this.other = [...this.other.filter((t) => s.t - t < AUDIO_RULES.windowMs), s.t];
    const frameMs = this.other.length > 1 ? (this.other[this.other.length - 1] - this.other[0]) / (this.other.length - 1) : 100;
    const speechMs = this.other.length * frameMs;
    if (speechMs < AUDIO_RULES.otherSpeechMs) return [];

    const known = this.candidatePitch.length >= AUDIO_RULES.baselineMin;
    const base = median(this.candidatePitch);
    const differs = known && Math.abs(s.pitch - base) / base > AUDIO_RULES.pitchDiff;
    const type = differs ? "SECOND_VOICE" : "BACKGROUND_SPEECH";
    if (!this.cool.ready("AUDIO", s.t, AUDIO_RULES.cooldownMs)) return [];
    this.other = [];
    return [{
      type,
      confidence: differs ? 0.7 : 0.55,
      durationMs: Math.round(speechMs),
      evidence: { pitch_hz: Math.round(s.pitch), candidate_pitch_hz: known ? Math.round(base) : 0, lips_moving: false },
    }];
  }
}

// ---------------------------------------------------------------- typing in the answer box

export const TYPING_RULES = { burstChars: 60, windowMs: 2000, maxCharsPerSecond: 25 };

export class TypingRule {
  edits: { t: number; added: number }[] = [];
  cool = new Cooldown();

  update(t: number, added: number): DetectorEvent[] {
    if (added <= 0) return [];
    this.edits = [...this.edits.filter((e) => t - e.t < TYPING_RULES.windowMs), { t, added }];
    const chars = this.edits.reduce((s, e) => s + e.added, 0);
    const burst = added >= TYPING_RULES.burstChars;
    const fast = chars / (TYPING_RULES.windowMs / 1000) > TYPING_RULES.maxCharsPerSecond;
    if ((burst || fast) && this.cool.ready("TYPING", t, 30_000)) {
      return [{ type: "UNUSUAL_TYPING", confidence: 0.45, evidence: { chars_in_2s: chars, single_insert: added } }];
    }
    return [];
  }
}
