/**
 * Measurements used by the integrity monitors. Pure functions, no browser APIs,
 * so they are unit tested in tests/proctor.test.ts.
 *
 * Face points follow the 68 landmark layout (face-api.js):
 *   36 to 41 left eye, 42 to 47 right eye, 30 nose tip, 60 to 67 inner lips.
 */

export type Pt = { x: number; y: number };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function centre(points: Pt[]): Pt {
  return {
    x: points.reduce((s, p) => s + p.x, 0) / points.length,
    y: points.reduce((s, p) => s + p.y, 0) / points.length,
  };
}

/** Head turn (yaw) and tilt (pitch), normalised by the distance between the eyes. */
export function headPose(p: Pt[]): { yaw: number; pitch: number } {
  const left = centre(p.slice(36, 42));
  const right = centre(p.slice(42, 48));
  const nose = p[30];
  const eyeDist = dist(left, right) || 1;
  const mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  return { yaw: (nose.x - mid.x) / eyeDist, pitch: (nose.y - mid.y) / eyeDist };
}

/** True when the head faces the screen (calibrated on sample recordings). */
export const facesScreen = (pose: { yaw: number; pitch: number }) =>
  Math.abs(pose.yaw) < 0.22 && pose.pitch > 0.2 && pose.pitch < 1.1;

/** Eye aspect ratio (open eye about 0.25 to 0.35, closed below 0.2). Average of both eyes. */
export function eyeAspectRatio(p: Pt[]): number {
  const ear = (e: Pt[]) => (dist(e[1], e[5]) + dist(e[2], e[4])) / (2 * (dist(e[0], e[3]) || 1));
  return (ear(p.slice(36, 42)) + ear(p.slice(42, 48))) / 2;
}

/** How open the mouth is: inner lip gap divided by mouth width. */
export function mouthOpenness(p: Pt[]): number {
  return dist(p[62], p[66]) / (dist(p[60], p[64]) || 1);
}

/**
 * Horizontal pupil position inside one eye image, 0 (left) to 1 (right).
 * `gray` holds the eye's pixels (row by row, `width` wide). The pupil is the darkest area.
 */
export function pupilPosition(gray: ArrayLike<number>, width: number): number | null {
  if (!gray.length || width < 4) return null;
  let min = Infinity;
  let sum = 0;
  for (let i = 0; i < gray.length; i++) {
    min = Math.min(min, gray[i]);
    sum += gray[i];
  }
  const mean = sum / gray.length;
  if (mean - min < 8) return null; // no contrast: eye closed or too dark
  const cut = min + (mean - min) * 0.35;
  let xs = 0;
  let n = 0;
  for (let i = 0; i < gray.length; i++) {
    if (gray[i] <= cut) {
      xs += i % width;
      n += 1;
    }
  }
  return n ? xs / n / (width - 1) : null;
}

/** Distance between two face descriptors (128 numbers). Same person is usually below 0.5. */
export function descriptorDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

export function averageDescriptor(list: ArrayLike<number>[]): number[] {
  const out = new Array(list[0].length).fill(0);
  list.forEach((d) => {
    for (let i = 0; i < out.length; i++) out[i] += d[i] / list.length;
  });
  return out;
}

/** Loudness (root mean square) of an audio frame. */
export function rms(frame: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return Math.sqrt(s / (frame.length || 1));
}

/**
 * Voice pitch in Hz by autocorrelation, or 0 when the frame is not voiced speech.
 * Human speech is roughly 75 to 400 Hz.
 */
export function pitchHz(frame: ArrayLike<number>, sampleRate: number): number {
  const n = frame.length;
  const minLag = Math.floor(sampleRate / 400);
  const maxLag = Math.min(Math.floor(sampleRate / 75), n - 1);
  let energy = 0;
  for (let i = 0; i < n; i++) energy += frame[i] * frame[i];
  if (energy === 0) return 0;
  let bestLag = 0;
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0;
    for (let i = 0; i + lag < n; i++) c += frame[i] * frame[i + lag];
    const norm = c / energy;
    if (norm > best) {
      best = norm;
      bestLag = lag;
    }
  }
  return best > 0.5 && bestLag ? sampleRate / bestLag : 0;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function stdev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}
