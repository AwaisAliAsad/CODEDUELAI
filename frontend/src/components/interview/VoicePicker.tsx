"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle, CircleNotch, Cloud, Cpu, Play, SpeakerHigh, Stop } from "@phosphor-icons/react";
import { interviewApi } from "@/lib/api";
import { previewDeviceVoice, stopNova } from "@/lib/nova";
import { DEFAULT_DEVICE_VOICE, DEVICE_VOICES, getVoiceChoice, setVoiceChoice, VoiceChoice, VoiceFamily } from "@/lib/voicePref";
import VoicePortrait from "./VoicePortrait";

type Voice = { id: string; name: string; description: string };

const SAMPLE = "Hi, I'm Nova. I'll be your interviewer today. Take your time, and talk me through your thinking.";

/**
 * Choose Nova's voice, with a sample of each. Always shown.
 *   Studio voices: the server's, natural, limited per day on free plans (greyed out when used up).
 *   On-device voices: Kokoro in this browser, no limit.
 * The choice is saved and Nova keeps that one voice for the whole interview.
 */
export default function VoicePicker() {
  const [studio, setStudio] = useState<Voice[]>([]);
  const [studioOk, setStudioOk] = useState(false);
  const [studioNote, setStudioNote] = useState("");
  const [chosen, setChosen] = useState<VoiceChoice | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const cache = useRef<Record<string, string>>({});

  useEffect(() => {
    const saved = getVoiceChoice();
    interviewApi
      .voices()
      .then((r) => {
        setStudio(r.voices);
        const ok = r.studio?.available ?? false;
        setStudioOk(ok);
        setStudioNote(r.studio?.note ?? "");
        if (saved) setChosen(saved);
        else setChosen(ok && r.default ? { family: "studio", id: r.default } : { family: "device", id: DEFAULT_DEVICE_VOICE });
      })
      .catch(() => setChosen(saved ?? { family: "device", id: DEFAULT_DEVICE_VOICE }));
    return () => {
      audio.current?.pause();
      stopNova();
      Object.values(cache.current).forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const key = (f: VoiceFamily, id: string) => `${f}:${id}`;

  function stop() {
    audio.current?.pause();
    stopNova();
    setPlaying(null);
  }

  async function preview(family: VoiceFamily, id: string) {
    const k = key(family, id);
    if (playing === k) return stop();
    stop();
    setError("");
    try {
      setLoading(k);
      if (family === "device") {
        setPlaying(k);
        setLoading(k);
        const result = await previewDeviceVoice(id, SAMPLE, () => setLoading(null));
        if (result === "failed") setError("This browser could not load the on-device voice. Try Chrome on a laptop.");
        if (result === "slow") setError("The voice is still getting ready. Press play again in a few seconds.");
        setPlaying((p) => (p === k ? null : p));
        return;
      }
      let url = cache.current[id];
      if (!url) {
        const buf = await interviewApi.voice(SAMPLE, id);
        url = URL.createObjectURL(new Blob([buf]));
        cache.current[id] = url;
      }
      const a = new Audio(url);
      audio.current = a;
      a.onended = () => setPlaying(null);
      setPlaying(k);
      setLoading(null);
      await a.play();
    } catch {
      setError("Could not play this voice. Please try again.");
      setPlaying(null);
    } finally {
      setLoading(null);
    }
  }

  function choose(family: VoiceFamily, id: string) {
    const c = { family, id };
    setChosen(c);
    setVoiceChoice(c);
  }

  const savedStudioBlocked = chosen?.family === "studio" && !studioOk;

  const card = (family: VoiceFamily, v: Voice, disabled: boolean) => {
    const k = key(family, v.id);
    const selected = chosen?.family === family && chosen.id === v.id;
    return (
      <div
        key={k}
        className={`group relative flex items-center gap-3 rounded-2xl border p-2.5 transition duration-300 ease-out ${
          selected
            ? "border-accent/70 bg-accent/[0.08] shadow-[0_0_0_4px_rgba(184,243,107,0.08)]"
            : disabled
              ? "border-white/5 bg-surface-1/50 opacity-50"
              : "border-white/[0.08] bg-surface-1/80 hover:-translate-y-0.5 hover:border-white/20"
        }`}
      >
        <div className="relative">
          <VoicePortrait id={v.id} size={56} active={selected} />
          <button
            type="button"
            disabled={disabled}
            onClick={() => preview(family, v.id)}
            aria-label={playing === k ? `Stop ${v.name}` : `Play a sample of ${v.name}`}
            className={`absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-canvas transition ${
              selected || playing === k ? "bg-accent text-black" : "bg-white text-black hover:bg-accent"
            }`}
          >
            {loading === k ? (
              <CircleNotch size={13} className="animate-spin" />
            ) : playing === k ? (
              <Stop size={12} weight="fill" />
            ) : (
              <Play size={12} weight="fill" />
            )}
          </button>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => choose(family, v.id)}
          aria-pressed={selected}
          className="min-w-0 flex-1 self-stretch text-left"
        >
          <span className="flex items-center gap-1.5 button-sm">
            {v.name}
            {selected && <CheckCircle size={15} weight="fill" className="text-accent" />}
          </span>
          <span className="block truncate caption-5 text-muted">{v.description}</span>
          {playing === k && (
            <span className="mt-1 flex h-3 items-end gap-[2px]" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="nova-mouth-talk w-[3px] rounded-full bg-accent" style={{ height: "100%", animationDelay: `${i * 70}ms` }} />
              ))}
            </span>
          )}
        </button>
      </div>
    );
  };

  return (
    <section className="mt-10" aria-labelledby="voice-label">
      <h2 id="voice-label" className="title-2 flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/15 text-accent"><SpeakerHigh size={13} weight="fill" /></span> Nova&apos;s voice
      </h2>
      <p className="mt-1 caption-2 text-muted">Pick a voice and press play to hear it. Nova keeps the voice you choose for the whole interview.</p>

      {studio.length > 0 && (
        <div className="mt-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 title-4"><Cloud size={16} /> Studio voices</span>
            <span className={`chip ${studioOk ? "chip-accent" : "chip-warn"}`}>{studioOk ? "Most natural" : "Not available today"}</span>
          </div>
          {!studioOk && studioNote && <p className="mt-1 caption-5 text-faint">{studioNote} Pick an on-device voice below.</p>}
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {studio.map((v) => card("studio", v, !studioOk))}
          </div>
        </div>
      )}

      <div className="mt-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 title-4"><Cpu size={16} /> On-device voices</span>
          <span className="chip">Free, no daily limit</span>
        </div>
        <p className="mt-1 caption-5 text-faint">Runs in your browser. The first play downloads the voice model once (about 90 MB).</p>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {DEVICE_VOICES.map((v) => card("device", v, false))}
        </div>
      </div>

      {savedStudioBlocked && (
        <p className="mt-3 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 caption-2 text-warn">
          Your chosen studio voice is not available today, so Nova would use an on-device voice. Pick one above to keep it the same every time.
        </p>
      )}
      {error && <p className="mt-2 caption-2 text-danger">{error}</p>}
    </section>
  );
}
