/**
 * Records the candidate's spoken answer so Whisper (on the server) can write it down.
 * Chrome's live speech recognition still drives the captions and turn taking; Whisper only
 * replaces the final text, because it gets technical words ("polymorphism", "overload") right.
 * Audio goes to the server once, is passed to Whisper and is never stored.
 */

/**
 * One set of microphone settings for every stream the interview opens.
 *
 * echoCancellation is off on purpose: on macOS, a page that captures the mic with echo
 * cancellation turns on the system's voice processing, which turns other sound down
 * almost to nothing, so Nova "speaks" but cannot be heard on laptop speakers. Nova's own
 * voice coming back through the mic is filtered in software instead (see isEcho and
 * isCandidateSpeech). The same settings everywhere also let Chrome share one capture.
 */
export const MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: true,
  autoGainControl: true,
};

const MIN_BYTES = 2000; // shorter than this is silence or a click

function pickType(): string {
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return types.find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) || "";
}

export class AnswerRecorder {
  private stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private opening: Promise<boolean> | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private buf: Float32Array<ArrayBuffer> | null = null;

  /** How loud the microphone is right now (RMS, about 0 to 0.3). 0 when unknown. */
  level(): number {
    const a = this.analyser;
    if (!a || !this.buf) return 0;
    if (this.ctx?.state === "suspended") this.ctx.resume().catch(() => undefined);
    a.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    return Math.sqrt(sum / this.buf.length);
  }

  /** Ask for the microphone once. false: no recording, the browser's text is used. */
  open(): Promise<boolean> {
    if (this.opening) return this.opening;
    this.opening = (async () => {
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return false;
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: MIC_CONSTRAINTS,
        });
        try {
          // A level meter on the same microphone: lets the interview notice speech even if
          // the browser's speech recognition has stopped working
          this.ctx = new AudioContext();
          const src = this.ctx.createMediaStreamSource(this.stream);
          this.analyser = this.ctx.createAnalyser();
          this.analyser.fftSize = 1024;
          this.buf = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
          src.connect(this.analyser);
        } catch {
          this.analyser = null;
        }
        return true;
      } catch {
        return false;
      }
    })();
    return this.opening;
  }

  /** Start a fresh recording (drops whatever was recorded before). */
  restart() {
    if (!this.stream) return;
    this.drop();
    try {
      const type = pickType();
      const rec = new MediaRecorder(this.stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      this.chunks = [];
      rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
      rec.start(500);
      this.rec = rec;
    } catch {
      this.rec = null;
    }
  }

  /** Stop and hand back the answer audio, or null when there is nothing worth sending. */
  finish(): Promise<Blob | null> {
    const rec = this.rec;
    this.rec = null;
    if (!rec || rec.state === "inactive") return Promise.resolve(null);
    return new Promise((resolve) => {
      // The recorder sometimes never reports that it stopped: never wait on it for long
      const giveUp = setTimeout(() => {
        rec.onstop = null;
        this.chunks = [];
        resolve(null);
      }, 1500);
      rec.onstop = () => {
        clearTimeout(giveUp);
        const blob = new Blob(this.chunks, { type: rec.mimeType || "audio/webm" });
        this.chunks = [];
        resolve(blob.size >= MIN_BYTES ? blob : null);
      };
      try {
        rec.stop();
      } catch {
        resolve(null);
      }
    });
  }

  drop() {
    if (this.rec && this.rec.state !== "inactive") {
      this.rec.ondataavailable = null;
      this.rec.onstop = null;
      try {
        this.rec.stop();
      } catch {
        /* already stopped */
      }
    }
    this.rec = null;
    this.chunks = [];
  }

  close() {
    this.drop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.analyser = null;
    this.opening = null;
  }
}

/** Whisper sometimes also writes down Nova's voice or invents words in silence: keep the browser's text then. */
export function pickTranscript(browser: string, whisper: string | null, nova = ""): string {
  const w = (whisper || "").trim();
  if (!w) return browser;
  if (nova && isEcho(w, nova)) return browser; // Whisper heard Nova through the speakers
  const count = (t: string) => t.split(/\s+/).filter(Boolean).length;
  const b = count(browser);
  if (b > 0 && count(w) > b * 2 + 8) return browser;
  if (b >= 4 && count(w) < b / 3) return browser;
  return w;
}

const wordsOf = (t: string) => t.toLowerCase().match(/[a-z0-9']+/g) || [];

/**
 * Nova's own words coming back through the speakers, not the candidate: at least three words,
 * nearly all of them from what Nova just said. Short real answers ("I don't know", "skip") are never echo.
 */
export function isEcho(heard: string, nova: string): boolean {
  const h = wordsOf(heard);
  if (h.length < 3 || !nova) return false;
  const said = new Set(wordsOf(nova));
  const own = h.filter((w) => !said.has(w)).length;
  return own / h.length < 0.25;
}
