/**
 * Nova's natural voice.
 *
 * With an OpenAI key on the server, each line is spoken with OpenAI text to speech
 * (SRS FE-4): sentences are fetched in parallel and played back to back, and the
 * caption shows each sentence word by word in time with the audio.
 *
 * Without it, the voice runs inside the browser:
 *
 * HeadTTS runs the Kokoro neural text to speech model on the user's machine
 * (WebGPU, or WASM on older machines). Nothing is sent to an external AI API.
 * If it cannot load (old browser, offline), hooks/useVoice.ts falls back to
 * the browser's built in voice.
 */

import { deviceVoice, getVoicePref } from "@/lib/voicePref";
import { interviewApi } from "@/lib/api";

const HEADTTS_URL = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4/+esm";
const HEADTTS_BASE = "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4";
let VOICE = "af_bella"; // the Kokoro voice in use, chosen on the setup page

/* eslint-disable @typescript-eslint/no-explicit-any */
let tts: any = null;
let audioCtx: AudioContext | null = null;
let ttsPromise: Promise<any> | null = null;
let playing: AudioBufferSourceNode[] = [];
let generation = 0; // bumped on every new line and on stop, so late audio from an old line is dropped

/** If Kokoro has not produced audio by then, the browser voice is used instead. */
const FIRST_AUDIO_TIMEOUT_MS = 5000;
/** Kokoro on a slow CPU can take a while for its first words of a line. */
const FIRST_DEVICE_AUDIO_TIMEOUT_MS = 8000;
/**
 * A next sentence that is this late means the on-device voice has stalled (it shares the
 * machine with the camera checks). A person never stops mid-sentence, so Nova finishes the
 * line at once with the backup voice and keeps that voice for the rest of the interview.
 */
const NEXT_AUDIO_TIMEOUT_MS = 2500;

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
  // Loaded before: a voice switched off in an earlier interview (it stalled) gets a fresh chance
  if (ttsPromise) return ttsPromise.then((engine) => {
    if (engine && !tts && !cloud) tts = engine;
    return engine;
  });
  VOICE = deviceVoice();
  ttsPromise = (async () => {
    try {
      audioCtx = audioCtx ?? new AudioContext();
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

let cloud = false; // OpenAI voice through the backend

let previewVoice: string | null = null; // a voice being tried on the setup page, not (yet) chosen

/** Switch the Kokoro voice. */
export async function setDeviceVoice(id: string) {
  if (id === VOICE) return;
  VOICE = id;
  jobs.clear();
  if (tts) tts.setup({ voice: id, language: "en-us", speed: 1, audioEncoding: "wav" });
}

/** Before Nova speaks: make sure Kokoro uses the chosen voice (a preview may have changed it). */
function applyChosenDeviceVoice() {
  const want = previewVoice ?? deviceVoice();
  if (want !== VOICE) setDeviceVoice(want);
}

/**
 * Play a sample line in one Kokoro voice. Resolves when it ends:
 * "ok", "slow" (loaded but not ready in time, try again) or "failed" (cannot run in this browser).
 */
export async function previewDeviceVoice(id: string, text: string, onCaption?: CaptionFn): Promise<"ok" | "slow" | "failed"> {
  stopNova();
  const engine = await loadVoice();
  if (!engine) return "failed";
  previewVoice = id;
  try {
    return (await speakNova(text, onCaption)) === "" ? "ok" : "slow";
  } finally {
    previewVoice = null;
  }
}

/** Use the server's OpenAI voice instead of loading the Kokoro model in the browser. */
export function enableCloudVoice() {
  cloud = true;
  if (!audioCtx) audioCtx = new AudioContext();
}

export const voiceReady = () => audioCtx !== null && (cloud || tts !== null);
/** Wait (up to `ms`) for the natural voice to finish loading, so the first line is not said in another voice. */
export async function waitForVoice(ms: number): Promise<void> {
  if (voiceReady() || !ttsPromise) return;
  await Promise.race([ttsPromise.catch(() => null), new Promise((r) => setTimeout(r, ms))]);
}

/** The server voice is in use (it is dropped for good after a failure). */
export const usingCloudVoice = () => cloud;

/** Called with the part of the line spoken so far, so captions follow the voice. */
export type CaptionFn = (spoken: string) => void;

const WORDS_PER_SECOND = 2.7; // for audio whose text is not known chunk by chunk

/** Reveal `text` word by word over `ms`, after `before` (the part already spoken). Returns a stop function. */
export function revealWords(before: string, text: string, ms: number, onCaption?: CaptionFn): () => void {
  if (!onCaption) return () => undefined;
  const words = text.split(/\s+/).filter(Boolean);
  const prefix = before ? `${before} ` : "";
  let n = 1;
  onCaption(prefix + words.slice(0, 1).join(" "));
  const step = Math.max(80, ms / Math.max(1, words.length));
  const t = setInterval(() => {
    n += 1;
    onCaption(prefix + words.slice(0, n).join(" "));
    if (n >= words.length) clearInterval(t);
  }, step);
  return () => clearInterval(t);
}

/** Split a line into speakable pieces: a short first piece so the voice starts fast. */
export function speechPieces(text: string): string[] {
  const sentences = (text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [text]).map((x) => x.trim()).filter(Boolean);
  const pieces: string[] = [];
  for (const sentence of sentences) {
    const last = pieces[pieces.length - 1];
    // Join very short sentences ("Okay.") to the next one; the first piece stays short
    if (last && pieces.length > 1 && last.split(" ").length < 6) pieces[pieces.length - 1] = `${last} ${sentence}`;
    else if (last && last.split(" ").length < 3) pieces[pieces.length - 1] = `${last} ${sentence}`;
    else pieces.push(sentence);
  }
  return pieces.flatMap((p) => (p.length > 180 ? p.split(/(?<=,)\s+/) : [p]));
}

/** Play one decoded audio chunk and wait until it ends. */
let analyser: AnalyserNode | null = null;
let levelBuf: Float32Array | null = null;

/*
 * Where Nova's audio leaves the page. Not straight to the AudioContext's speakers: when the
 * microphone turns on, macOS often switches the output device (Bluetooth headphones move to
 * headset mode, or the default speaker changes), and an AudioContext keeps playing into the
 * old device, so Nova "talks" in silence. An <audio> element follows the current device, and
 * is re-attached whenever the devices change.
 */
let speaker: HTMLAudioElement | null = null;
let speakerStream: MediaStreamAudioDestinationNode | null = null;
let deviceWatch = false;

function attachSpeaker() {
  if (!speaker || !speakerStream) return;
  speaker.srcObject = speakerStream.stream;
  speaker.play().catch(() => {
    // The browser would not start the <audio> element: fall back to the context's own output
    if (analyser) {
      try {
        analyser.disconnect();
      } catch {
        /* not connected */
      }
      analyser.connect(audioCtx!.destination);
    }
  });
}

function onDevicesChanged() {
  if (audioCtx && audioCtx.state !== "running") audioCtx.resume().catch(() => undefined);
  if (speaker) {
    speaker.pause();
    attachSpeaker(); // pick up the new default output
  }
}

/** Every sentence Nova says passes through this, so her avatar can move with her real voice. */
function outputAnalyser(): AnalyserNode {
  if (!analyser || analyser.context !== audioCtx) {
    analyser = audioCtx!.createAnalyser();
    analyser.fftSize = 512;
    levelBuf = new Float32Array(analyser.fftSize);
    try {
      speakerStream = audioCtx!.createMediaStreamDestination();
      analyser.connect(speakerStream);
      speaker = speaker ?? new Audio();
      speaker.autoplay = true;
      attachSpeaker();
    } catch {
      speaker = null;
      analyser.connect(audioCtx!.destination);
    }
    if (!deviceWatch && navigator.mediaDevices?.addEventListener) {
      deviceWatch = true;
      navigator.mediaDevices.addEventListener("devicechange", onDevicesChanged);
      audioCtx!.addEventListener("statechange", () => {
        if (audioCtx && audioCtx.state !== "running" && audioCtx.state !== "closed") audioCtx.resume().catch(() => undefined);
      });
    }
  }
  if (speaker && speaker.paused) attachSpeaker();
  return analyser;
}

/** How loud Nova is right now, 0 to 1 (0 when silent or using the browser's voice). */
export function novaLevel(): number {
  if (!analyser || !levelBuf || playing.length === 0) return 0;
  analyser.getFloatTimeDomainData(levelBuf as Float32Array<ArrayBuffer>);
  let sum = 0;
  for (let i = 0; i < levelBuf.length; i++) sum += levelBuf[i] * levelBuf[i];
  return Math.min(1, Math.sqrt(sum / levelBuf.length) * 5);
}

function play(buffer: AudioBuffer, gen: number): Promise<void> {
  return new Promise((resolve) => {
    if (!audioCtx || gen !== generation) return resolve();
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(outputAnalyser());
    src.onended = () => {
      playing = playing.filter((p) => p !== src);
      resolve();
    };
    playing.push(src);
    src.start();
    // Safety net: if the audio device stalls and onended never fires, carry on anyway
    setTimeout(resolve, buffer.duration * 1000 + 1500);
  });
}

/** Audio for one line, synthesised in the background and played as it arrives. */
interface Job {
  chunks: AudioBuffer[];
  texts?: string[]; // text of each chunk, when known (OpenAI voice)
  silent: number;
  done: boolean;
  wake: (() => void)[];
}
const jobs = new Map<string, Job>();
const jobVoice = new Map<string, string>(); // the Kokoro voice each prepared line was made in

function startCloudJob(text: string): Job {
  const pieces = speechPieces(text);
  const job: Job = { chunks: [], texts: [], silent: 0, done: false, wake: [] };
  const notify = () => job.wake.splice(0).forEach((w) => w());
  // Fetch every piece at once, play them in order
  const audio = pieces.map((p) => interviewApi.voice(p, getVoicePref()).then((buf) => audioCtx!.decodeAudioData(buf)));
  (async () => {
    for (let i = 0; i < pieces.length; i++) {
      try {
        job.chunks.push(await audio[i]);
        job.texts!.push(pieces[i]);
      } catch (err) {
        // Out of server voice (daily limit) or offline: switch for the rest of the visit, never back and forth
        console.warn("Server voice failed, using one backup voice from now on", err);
        cloud = false;
        loadVoice();
        break;
      }
      notify();
    }
    job.done = true;
    notify();
  })();
  return job;
}

function startJob(text: string): Job {
  if (cloud) return startCloudJob(text);
  applyChosenDeviceVoice();
  // Name the voice on every request: HeadTTS otherwise uses whatever voice was set last
  // (a sample played on the setup page could leave its voice behind)
  const voice = previewVoice ?? deviceVoice();
  const job: Job = { chunks: [], silent: 0, done: false, wake: [] };
  const notify = () => job.wake.splice(0).forEach((w) => w());
  const onAudio = (message: any) => {
    const audio = message?.type === "audio" ? message.data?.audio : null;
    if (!audio) return;
    if (peakLevel(audio) < SILENT_PEAK) job.silent++; // never play silence
    else job.chunks.push(audio);
    notify();
  };
  // Piece by piece, short first piece: Nova starts talking as soon as the first few words are ready
  const engine = tts;
  (async () => {
    for (const piece of speechPieces(text)) await engine.synthesize({ input: piece, voice }, onAudio);
  })()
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
    jobVoice.set(t, deviceVoice());
  });
}

/**
 * Speak with the natural voice. Resolves when Nova has finished talking, with the
 * part of the line still to be said: "" when all of it was spoken (or stopped on purpose),
 * the whole line if the voice is not ready or too slow to start, and the rest of
 * the line if the voice failed part way. The caller says that part with another voice.
 */
export async function speakNova(text: string, onCaption?: CaptionFn): Promise<string> {
  if (!voiceReady()) return text;
  const gen = ++generation;
  try {
    // resume() can wait forever (no recent click, or the audio device changed): never hang on it
    if (audioCtx!.state !== "running") {
      await Promise.race([audioCtx!.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 1500))]);
    }
    if (audioCtx!.state !== "running") return text; // the browser blocked audio (no click on this page yet)

    // A line prepared earlier in another voice is made again in the chosen one
    const want = previewVoice ?? deviceVoice();
    const ready = !cloud && jobVoice.get(text) !== want ? undefined : jobs.get(text);
    const job = ready ?? startJob(text);
    jobs.delete(text);
    jobVoice.delete(text);
    // A voice sample on the setup page may wait longer: nothing else is waiting on it
    const sample = previewVoice !== null;
    const firstWait = job.texts ? FIRST_AUDIO_TIMEOUT_MS : sample ? 30_000 : FIRST_DEVICE_AUDIO_TIMEOUT_MS;
    const nextWait = sample ? 10_000 : NEXT_AUDIO_TIMEOUT_MS;
    const first = await Promise.race([chunkAt(job, 0), new Promise<null>((r) => setTimeout(() => r(null), firstWait))]);
    if (!first) {
      if (job.done && job.silent > 0) {
        console.warn("Kokoro produced silence, switching to the browser voice");
        tts = null; // stop using it for the rest of the visit
      } else if (!job.texts && !sample) {
        console.warn("On-device voice too slow, using the browser voice from now on");
        tts = null; // one switch for good, never back and forth
      }
      return text;
    }
    // Play sentence by sentence as they arrive; the caption follows the audio
    let spoken = "";
    let played = 0;
    const allWords = text.split(/\s+/).filter(Boolean);
    const next = (i: number) =>
      Promise.race([chunkAt(job, i), new Promise<null>((r) => setTimeout(() => r(null), nextWait))]);
    for (let i = 0, chunk: AudioBuffer | null = first; chunk && gen === generation; chunk = await next(++i)) {
      let piece: string;
      if (job.texts) {
        piece = job.texts[i];
      } else {
        // Kokoro: chunk text unknown, estimate it from the chunk's length
        const n = Math.max(1, Math.round(chunk.duration * WORDS_PER_SECOND));
        piece = allWords.slice(played, played + n).join(" ");
        played += n;
      }
      const stop = piece ? revealWords(spoken, piece, chunk.duration * 1000 * 0.92, onCaption) : () => undefined;
      await play(chunk, gen);
      stop();
      if (piece) spoken = `${spoken} ${piece}`.trim();
      onCaption?.(spoken);
    }
    if (gen === generation && job.texts && job.done) {
      // Voice failed part way: hand back only the pieces not yet said
      const rest = speechPieces(text).slice(job.texts.length).join(" ");
      if (rest) return rest;
    }
    if (gen === generation && !job.texts && !job.done && played < allWords.length) {
      // Kokoro was too slow with the next sentence: the rest is said by the backup voice, never skipped
      console.warn("On-device voice stalled mid-line, using the browser voice from now on");
      if (!sample) tts = null;
      return allWords.slice(played).join(" ");
    }
    onCaption?.(text);
    return ""; // finished, or stopped on purpose (then the line must not be repeated)
  } catch (err) {
    console.warn("Voice failed", err);
    return text;
  }
}

/**
 * The on-device voice could not say a line even after a retry: stop using it for the rest of
 * the visit, so every later line uses the same backup voice (one switch, never back and forth).
 */
export function giveUpDeviceVoice() {
  if (!cloud && tts) {
    console.warn("On-device voice keeps failing, using the browser voice for the rest of the interview");
    tts = null;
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
