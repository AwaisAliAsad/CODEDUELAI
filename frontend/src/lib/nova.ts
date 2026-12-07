/**
 * Nova's natural voice, running inside the browser.
 *
 * HeadTTS runs the Kokoro neural text to speech model on the user's machine
 * (WebGPU, or WASM on older machines). Nothing is sent to an external AI API.
 * If it cannot load (old browser, offline), hooks/useVoice.ts falls back to
 * the browser's built in voice.
 */

const HEADTTS_URL = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4/+esm";
const HEADTTS_BASE = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4";
const VOICE = "af_bella";

/* eslint-disable @typescript-eslint/no-explicit-any */
let tts: any = null;
let audioCtx: AudioContext | null = null;
let ttsPromise: Promise<any> | null = null;
let playing: AudioBufferSourceNode[] = [];
let generation = 0; // bumped on every new line and on stop, so late audio from an old line is dropped

/** If Kokoro has not produced audio by then, the browser voice is used instead. */
const FIRST_AUDIO_TIMEOUT_MS = 5000;

/** Loudest sample in a clip. Some GPU and driver combinations make Kokoro output pure silence. */
export function peakLevel(buffer: AudioBuffer): number {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i]);
    if (v > peak) peak = v;
  }
  return peak;
}
const SILENT_PEAK = 0.01;
const SETUP_KEY = "codeduel-nova-voice-setup-v2";
const SETUP_TIMEOUT_MS = 40_000; // a setup that is not ready by then is skipped (slow download or stuck GPU)

/** Setups tried in order until one produces audible speech. */
const SETUPS = [
  { name: "gpu fp32, local voice", endpoints: ["webgpu"], local: true }, // fast; fp16 gave pure silence on some Macs
  { name: "cpu, local voice", endpoints: ["wasm"], local: true },
  { name: "cpu, hosted voice", endpoints: ["wasm"], local: false },
];

/** Load the Kokoro voice once per visit (about 90 to 160 MB, cached by the browser). */
export function loadVoice(): Promise<any> {
  if (ttsPromise) return ttsPromise;
  ttsPromise = (async () => {
    try {
      audioCtx = new AudioContext();
      const { HeadTTS } = await import(/* webpackIgnore: true */ HEADTTS_URL);
      // Start from the setup that worked last time on this device
      const saved = Number(localStorage.getItem(SETUP_KEY) ?? 0);
      const order = [...SETUPS.slice(saved), ...SETUPS.slice(0, saved)];
      for (const setup of order) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const limit = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("took too long")), SETUP_TIMEOUT_MS);
          });
          const instance = new HeadTTS({
            endpoints: setup.endpoints,
            languages: ["en-us"],
            voices: [VOICE],
            dtypeWebgpu: "fp32",
            dtypeWasm: "q8",
            workerModule: `${HEADTTS_BASE}/modules/worker-tts.mjs`,
            dictionaryURL: `${HEADTTS_BASE}/dictionaries/`,
            // Voice file served by this app (public/voices); the last setup uses the library's own source
            ...(setup.local ? { voiceURL: `${window.location.origin}/voices` } : {}),
            audioCtx,
          });
          await Promise.race([instance.connect(), limit]);
          instance.setup({ voice: VOICE, language: "en-us", speed: 1, audioEncoding: "wav" });
          // Warm up (the first synthesis is slow) and make sure the output is not silent
          let peak = 0;
          await Promise.race([
            instance.synthesize({ input: "Hello there." }, (m: any) => {
              const audio = m?.type === "audio" ? m.data?.audio : null;
              if (audio) peak = Math.max(peak, peakLevel(audio));
            }),
            limit,
          ]);
          clearTimeout(timer);
          if (peak >= SILENT_PEAK) {
            localStorage.setItem(SETUP_KEY, String(SETUPS.indexOf(setup)));
            tts = instance;
            return instance;
          }
          console.warn(`Kokoro produced silence (${setup.name}), trying the next setup`);
          instance.close?.();
        } catch (err) {
          clearTimeout(timer);
          console.warn(`Kokoro setup failed (${setup.name})`, err);
        }
      }
      console.warn("Kokoro voice not usable on this device, using browser voice");
      return null;
    } catch (err) {
      console.warn("Kokoro voice not available, using browser voice", err);
      ttsPromise = null;
      return null;
    }
  })();
  return ttsPromise;
}

export const voiceReady = () => tts !== null && audioCtx !== null;

/** Play one decoded audio chunk and wait until it ends. */
function play(buffer: AudioBuffer, gen: number): Promise<void> {
  return new Promise((resolve) => {
    if (!audioCtx || gen !== generation) return resolve();
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(audioCtx.destination);
    src.onended = () => {
      playing = playing.filter((p) => p !== src);
      resolve();
    };
    playing.push(src);
    src.start();
  });
}

/** Audio for one line, synthesised in the background and played as it arrives. */
interface Job {
  chunks: AudioBuffer[];
  silent: number;
  done: boolean;
  wake: (() => void)[];
}
const jobs = new Map<string, Job>();

function startJob(text: string): Job {
  const job: Job = { chunks: [], silent: 0, done: false, wake: [] };
  const notify = () => job.wake.splice(0).forEach((w) => w());
  tts
    .synthesize({ input: text }, (message: any) => {
      const audio = message?.type === "audio" ? message.data?.audio : null;
      if (!audio) return;
      if (peakLevel(audio) < SILENT_PEAK) job.silent++; // never play silence
      else job.chunks.push(audio);
      notify();
    })
    .catch((err: unknown) => console.warn("Kokoro speech failed", err))
    .finally(() => {
      job.done = true;
      notify();
    });
  return job;
}

/** Chunk i of a job, or null when the line has no more audio. */
function chunkAt(job: Job, i: number): Promise<AudioBuffer | null> {
  if (job.chunks[i]) return Promise.resolve(job.chunks[i]);
  if (job.done) return Promise.resolve(null);
  return new Promise((resolve) => job.wake.push(() => chunkAt(job, i).then(resolve)));
}

/**
 * Start preparing lines Nova is about to say, so each one is ready the moment
 * the previous one ends (no gap while the voice is generated).
 */
export function prefetchNova(texts: string[]) {
  if (!voiceReady()) return;
  texts.forEach((t) => {
    if (t && !jobs.has(t)) jobs.set(t, startJob(t));
  });
}

/**
 * Speak with the Kokoro voice. Resolves when Nova has finished talking.
 * Returns false if the voice is not ready, fails, or is too slow to start,
 * so the caller can use the browser voice instead.
 */
export async function speakNova(text: string): Promise<boolean> {
  if (!voiceReady()) return false;
  const gen = ++generation;
  try {
    if (audioCtx!.state === "suspended") await audioCtx!.resume().catch(() => undefined);
    if (audioCtx!.state !== "running") return false; // the browser blocked audio (no click on this page yet)

    const job = jobs.get(text) ?? startJob(text);
    jobs.delete(text);
    const first = await Promise.race([
      chunkAt(job, 0),
      new Promise<null>((r) => setTimeout(() => r(null), FIRST_AUDIO_TIMEOUT_MS)),
    ]);
    if (!first) {
      if (job.done && job.silent > 0) {
        console.warn("Kokoro produced silence, switching to the browser voice");
        tts = null; // stop using it for the rest of the visit
      } else {
        console.warn("Kokoro voice too slow, using browser voice for this line");
      }
      return false;
    }
    // Play sentence by sentence as they arrive
    for (let i = 0, chunk: AudioBuffer | null = first; chunk && gen === generation; chunk = await chunkAt(job, ++i)) {
      await play(chunk, gen);
    }
    return true; // finished, or stopped on purpose (then the line must not be repeated)
  } catch (err) {
    console.warn("Kokoro speech failed", err);
    return false;
  }
}

export function stopNova() {
  generation++;
  jobs.clear();
  playing.forEach((src) => {
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
  });
  playing = [];
}
