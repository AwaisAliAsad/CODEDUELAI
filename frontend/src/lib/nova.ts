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
let stopped = false;

/** Load the Kokoro voice once per visit (about 90 to 160 MB, cached by the browser). */
export function loadVoice(): Promise<any> {
  if (ttsPromise) return ttsPromise;
  ttsPromise = (async () => {
    try {
      audioCtx = new AudioContext();
      const { HeadTTS } = await import(/* webpackIgnore: true */ HEADTTS_URL);
      const instance = new HeadTTS({
        endpoints: ["webgpu", "wasm"],
        languages: ["en-us"],
        voices: [VOICE],
        dtypeWebgpu: "fp16",
        dtypeWasm: "q8",
        workerModule: `${HEADTTS_BASE}/modules/worker-tts.mjs`,
        dictionaryURL: `${HEADTTS_BASE}/dictionaries/`,
        audioCtx,
      });
      await instance.connect();
      instance.setup({ voice: VOICE, language: "en-us", speed: 1, audioEncoding: "wav" });
      tts = instance;
      return instance;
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
function play(buffer: AudioBuffer): Promise<void> {
  return new Promise((resolve) => {
    if (!audioCtx || stopped) return resolve();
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
 * Returns false if the voice is not ready, so the caller can use the browser voice.
 */
export async function speakNova(text: string): Promise<boolean> {
  if (!voiceReady()) return false;
  stopped = false;
  try {
    if (audioCtx!.state === "suspended") await audioCtx!.resume();
    // Sentences arrive one by one; play each as soon as it is ready
    let queue = Promise.resolve();
    await tts.synthesize({ input: text }, (message: any) => {
      const audio = message?.type === "audio" ? message.data?.audio : null;
      if (audio) queue = queue.then(() => play(audio));
    });
    await queue;
    return true;
  } catch (err) {
    console.warn("Kokoro speech failed", err);
    return false;
  }
}

export function stopNova() {
  stopped = true;
  playing.forEach((src) => {
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
  });
  playing = [];
}
