/**
 * Nova's 3D body and natural voice, both running inside the browser.
 *
 *   TalkingHead  3D avatar (three.js) with lip sync, blinking, head movement and moods
 *   HeadTTS      Kokoro neural text to speech (WebGPU, or WASM on older machines)
 *
 * Both libraries load from a CDN through the import map in app/layout.tsx.
 * Nothing is sent to an external AI API: the voice model runs on the user's machine.
 * If anything fails (old browser, no WebGPU/WASM, offline), the app falls back to
 * the 2D avatar and the browser's built in voice (see hooks/useVoice.ts).
 */

const HEADTTS_URL = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4/+esm";
const HEADTTS_BASE = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4";
const AVATAR_URL = "/avatars/nova.glb";
const VOICE = "af_bella";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Head = any;
type Tts = any;

let head: Head | null = null;
let tts: Tts | null = null;
let ttsPromise: Promise<Tts | null> | null = null;

// Bare specifier resolved by the import map. A variable keeps webpack from bundling it.
const TALKINGHEAD = "talkinghead";

/** Show Nova's 3D avatar inside `container`. Resolves false if 3D is not possible. */
export async function mountAvatar(container: HTMLElement): Promise<boolean> {
  try {
    const { TalkingHead } = await import(/* webpackIgnore: true */ TALKINGHEAD);
    const instance = new TalkingHead(container, {
      ttsEndpoint: null, // we bring our own voice (HeadTTS)
      lipsyncModules: ["en"],
      lipsyncLang: "en",
      cameraView: "upper",
      cameraRotateEnable: false,
      cameraZoomEnable: false,
      cameraPanEnable: false,
      avatarIdleEyeContact: 0.6,
      avatarSpeakingEyeContact: 0.8,
      mixerGainSpeech: 3,
    });
    await instance.showAvatar({ url: AVATAR_URL, body: "F", avatarMood: "happy", lipsyncLang: "en" });
    head = instance;
    loadVoice(); // start downloading the voice model in the background
    return true;
  } catch (err) {
    console.warn("Nova 3D avatar not available, using 2D", err);
    return false;
  }
}

export function unmountAvatar() {
  try {
    head?.stopSpeaking?.();
    head?.stop?.();
  } catch {
    /* already gone */
  }
  head = null;
}

/** Load the Kokoro voice once per page visit (about 90 to 160 MB, cached by the browser). */
export function loadVoice(): Promise<Tts | null> {
  if (ttsPromise) return ttsPromise;
  ttsPromise = (async () => {
    try {
      const { HeadTTS } = await import(/* webpackIgnore: true */ HEADTTS_URL);
      const instance = new HeadTTS({
        endpoints: ["webgpu", "wasm"],
        languages: ["en-us"],
        voices: [VOICE],
        dtypeWebgpu: "fp16",
        dtypeWasm: "q8",
        workerModule: `${HEADTTS_BASE}/modules/worker-tts.mjs`,
        dictionaryURL: `${HEADTTS_BASE}/dictionaries/`,
        audioCtx: head?.audioCtx || undefined, // share the avatar's audio so lips and sound stay in sync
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

export const avatarReady = () => head !== null;
export const voiceReady = () => head !== null && tts !== null;

/** Set Nova's facial mood: neutral, happy, ... */
export function setMood(mood: "neutral" | "happy") {
  try {
    head?.setMood?.(mood);
  } catch {
    /* ignore */
  }
}

/**
 * Speak with lip sync. Resolves when Nova has finished talking.
 * Returns false if the 3D voice is not ready, so the caller can use the browser voice.
 */
export async function speakNova(text: string): Promise<boolean> {
  if (!voiceReady()) return false;
  try {
    head.makeEyeContact?.(1000);
    await tts.synthesize({ input: text }, (message: any) => {
      if (message?.type === "audio") head.speakAudio(message.data, {});
    });
    // synthesize() resolves when the audio is generated; wait for playback to end
    await new Promise<void>((resolve) => {
      const started = Date.now();
      const check = () => {
        if (!head || (!head.isSpeaking && Date.now() - started > 300) || Date.now() - started > 120_000) resolve();
        else setTimeout(check, 120);
      };
      check();
    });
    return true;
  } catch (err) {
    console.warn("Kokoro speech failed", err);
    return false;
  }
}

export function stopNova() {
  try {
    head?.stopSpeaking?.();
  } catch {
    /* ignore */
  }
}
