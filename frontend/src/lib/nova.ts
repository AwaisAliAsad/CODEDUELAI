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
const SETUP_KEY = "codeduel-nova-voice-setup";

/** Setups tried in order until one produces audible speech. */
const SETUPS = [
  { name: "gpu, local voice", endpoints: ["webgpu"], local: true },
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
        try {
          const instance = new HeadTTS({
            endpoints: setup.endpoints,
            languages: ["en-us"],
            voices: [VOICE],
            dtypeWebgpu: "fp16",
            dtypeWasm: "q8",
            workerModule: `${HEADTTS_BASE}/modules/worker-tts.mjs`,
            dictionaryURL: `${HEADTTS_BASE}/dictionaries/`,
            // Voice file served by this app (public/voices); the last setup uses the library's own source
            ...(setup.local ? { voiceURL: `${window.location.origin}/voices` } : {}),
            audioCtx,
          });
          await instance.connect();
          instance.setup({ voice: VOICE, language: "en-us", speed: 1, audioEncoding: "wav" });
          // Warm up (the first synthesis is slow) and make sure the output is not silent
          let peak = 0;
          await instance.synthesize({ input: "Hello there." }, (m: any) => {
            const audio = m?.type === "audio" ? m.data?.audio : null;
            if (audio) peak = Math.max(peak, peakLevel(audio));
          });
          if (peak >= SILENT_PEAK) {
            localStorage.setItem(SETUP_KEY, String(SETUPS.indexOf(setup)));
            tts = instance;
            return instance;
          }
          console.warn(`Kokoro produced silence (${setup.name}), trying the next setup`);
          instance.close?.();
        } catch (err) {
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

    // Sentences arrive one by one; play each as soon as it is ready
    let queue = Promise.resolve();
    let silentChunks = 0;
    let gotAudio!: () => void;
    const firstAudio = new Promise<void>((r) => (gotAudio = r));
    const synth = tts.synthesize({ input: text }, (message: any) => {
      const audio = message?.type === "audio" ? message.data?.audio : null;
      if (audio && gen === generation) {
        if (peakLevel(audio) < SILENT_PEAK) {
          silentChunks++;
          return; // never play silence; if the whole line is silent the browser voice takes over
        }
        gotAudio();
        queue = queue.then(() => play(audio, gen));
      }
    });
    const started = await Promise.race([
      firstAudio.then(() => true),
      synth.then(() => false), // finished with nothing audible
      new Promise<boolean>((r) => setTimeout(() => r(false), FIRST_AUDIO_TIMEOUT_MS)),
    ]);
    if (!started && silentChunks > 0) {
      console.warn("Kokoro produced silence, switching to the browser voice");
      tts = null; // stop using it for the rest of the visit
    }
    if (!started) {
      if (gen === generation) generation++; // drop this line's audio if it arrives later
      console.warn("Kokoro voice too slow, using browser voice for this line");
      return false;
    }
    await synth;
    await queue;
    return true; // finished, or stopped on purpose (then the line must not be repeated)
  } catch (err) {
    console.warn("Kokoro speech failed", err);
    return false;
  }
}

export function stopNova() {
  generation++;
  playing.forEach((src) => {
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
  });
  playing = [];
}
