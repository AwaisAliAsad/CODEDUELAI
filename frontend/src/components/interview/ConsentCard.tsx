"use client";

import { ReactNode, useState } from "react";
import { AppWindow, CaretDown, Check as CheckIcon, Database, Microphone, ShieldCheck, UserFocus, VideoCamera, Wheelchair } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { ConsentIn } from "@/lib/api";

interface Props {
  retentionDays: number;
  saving: boolean;
  error: string;
  onSubmit: (data: ConsentIn) => void;
}

/**
 * Explicit, informed consent before the camera or microphone is touched.
 * Short summary first; the full wording is one click away.
 * Candidates who cannot use a camera or microphone choose the accessible option:
 * no behaviour scoring, answers count for the full score, and a recruiter reviews.
 */
export default function ConsentCard({ retentionDays, saving, error, onSubmit }: Props) {
  const [mode, setMode] = useState<"full" | "accommodated">("full");
  const [camera, setCamera] = useState(false);
  const [microphone, setMicrophone] = useState(false);
  const [browser, setBrowser] = useState(false);
  const [reason, setReason] = useState("");

  const ready = browser && (mode === "full" ? camera && microphone : reason.trim().length >= 5);
  const all = mode === "full" ? camera && microphone && browser : browser;
  const setAll = (v: boolean) => {
    setBrowser(v);
    if (mode === "full") {
      setCamera(v);
      setMicrophone(v);
    }
  };

  const tiles = [
    { icon: <VideoCamera size={18} />, title: "Camera", text: "Face in view, who is there, where you look", on: mode === "full" },
    { icon: <Microphone size={18} />, title: "Microphone", text: "A second voice. Answers turned into text", on: mode === "full" },
    { icon: <AppWindow size={18} />, title: "Browser", text: "Tab switches, full screen, copy and paste", on: true },
    { icon: <Database size={18} />, title: "Stored", text: `Event logs only. Deleted after ${retentionDays} days`, on: true },
  ];

  return (
    <section className="card card-glow flex flex-col gap-6 p-6 sm:p-7" aria-labelledby="consent-title">
      <div className="relative">
        <p className="eyebrow flex items-center gap-2">
          <ShieldCheck size={15} weight="fill" /> Before you start
        </p>
        <h2 id="consent-title" className="heading-5 mt-3">Fair-play monitoring</h2>
        <p className="mt-1.5 body-6 text-muted">Nothing starts until you agree. You see what the recruiter sees.</p>
      </div>

      <ul className="relative grid grid-cols-2 gap-2.5">
        {tiles.map((t) => (
          <li
            key={t.title}
            className={`rounded-2xl border p-3.5 transition duration-300 ${t.on ? "border-white/[0.08] bg-white/[0.03]" : "border-white/5 opacity-40"}`}
          >
            <span className="icon-tile h-9 w-9">{t.icon}</span>
            <p className="mt-2.5 title-4">{t.title}</p>
            <p className="mt-0.5 caption-5 leading-relaxed text-muted">{t.text}</p>
          </li>
        ))}
      </ul>

      <p className="relative flex items-center gap-2.5 rounded-xl border border-accent/20 bg-accent/[0.06] px-3.5 py-2.5 caption-2 text-white/80">
        <UserFocus size={18} className="shrink-0 text-accent" />
        A person reviews every flag. Nothing is judged as cheating automatically.
      </p>

      <details className="group relative -mt-2">
        <summary className="flex cursor-pointer list-none items-center gap-1 caption-4 text-muted transition hover:text-white">
          <CaretDown size={13} className="transition group-open:rotate-180" /> Full details
        </summary>
        <div className="mt-3 flex flex-col gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 caption-5 leading-relaxed text-muted">
          <p><b className="text-white/80">Camera:</b> whether your face is visible, how many people are in view, head and eye direction, and whether the same person stays in front of the camera. Analysed in your browser only.</p>
          <p><b className="text-white/80">Microphone:</b> whether speech is heard while your lips are still, which can mean another voice. Your accent, words and way of speaking are never judged. Answers are turned into text by your browser and by a speech-to-text service (Whisper); only the audio of each answer is sent, and it is not kept.</p>
          <p><b className="text-white/80">Browser:</b> leaving this tab or window, leaving full screen, the interview open twice, and copy, paste or screenshot keys. Other apps, tabs and your screen cannot be seen. Keystrokes are never recorded.</p>
          <p><b className="text-white/80">Stored:</b> event records (type, time, duration, confidence) and behaviour percentages, so a recruiter can review them. No video, audio or images. Deleted after {retentionDays} days.</p>
          <p>A camera or microphone failure is recorded as a technical issue, not as cheating.</p>
        </div>
      </details>

      <fieldset className="relative">
        <legend className="title-4">How do you want to take part?</legend>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <ModeOption checked={mode === "full"} onChange={() => setMode("full")} icon={<VideoCamera size={18} />} title="Standard" text="Camera, mic and browser" />
          <ModeOption
            checked={mode === "accommodated"}
            onChange={() => setMode("accommodated")}
            icon={<Wheelchair size={18} />}
            title="Accessible"
            text="No camera or mic. A recruiter reviews"
          />
        </div>
      </fieldset>

      <fieldset className="relative">
        <div className="flex items-center justify-between">
          <legend className="title-4">Your consent</legend>
          <button type="button" onClick={() => setAll(!all)} className="caption-4 text-accent hover:underline">
            {all ? "Clear all" : "Agree to all"}
          </button>
        </div>
        <div className="mt-2.5 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02]">
          {mode === "full" && (
            <>
              <Toggle checked={camera} onChange={setCamera} icon={<VideoCamera size={16} />} label="Camera monitoring" />
              <Toggle checked={microphone} onChange={setMicrophone} icon={<Microphone size={16} />} label="Microphone monitoring" />
            </>
          )}
          <Toggle checked={browser} onChange={setBrowser} icon={<AppWindow size={16} />} label="Browser activity monitoring" />
        </div>
        {mode === "accommodated" && (
          <label className="mt-3 flex flex-col gap-1">
            <span className="body-5">Why can&apos;t you use a camera or microphone?</span>
            <span className="caption-5 text-muted">Only the reviewing recruiter sees this. Stored encrypted.</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={2}
              className="input mt-1 resize-none"
              placeholder="For example: I use a screen reader, or my laptop has no working camera"
            />
          </label>
        )}
      </fieldset>

      {error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 caption-2 text-danger">{error}</p>}

      <Button
        size="lg"
        className={`relative ${ready ? "shadow-[0_10px_30px_-10px_rgba(184,243,107,0.6)]" : ""}`}
        onClick={() =>
          onSubmit({ mode, camera: mode === "full" && camera, microphone: mode === "full" && microphone, browser_monitoring: browser, accommodation_reason: mode === "accommodated" ? reason.trim() : undefined })
        }
        disabled={!ready || saving}
      >
        {saving ? "Saving…" : mode === "full" ? "Agree and turn on camera" : "Agree and continue"}
      </Button>
    </section>
  );
}

function ModeOption({ checked, onChange, title, text, icon }: { checked: boolean; onChange: () => void; title: string; text: string; icon: ReactNode }) {
  return (
    <label
      className={`relative flex cursor-pointer flex-col gap-2 rounded-2xl border p-3.5 transition duration-300 ease-out ${
        checked ? "border-accent/70 bg-accent/[0.08] shadow-[0_0_0_4px_rgba(184,243,107,0.08)]" : "border-white/[0.08] hover:border-white/20"
      }`}
    >
      <input type="radio" name="mode" checked={checked} onChange={onChange} className="sr-only" />
      <span className="flex items-center justify-between">
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${checked ? "bg-accent text-accent-ink" : "border border-white/10 bg-white/[0.04] text-white"}`}>{icon}</span>
        <span className={`flex h-5 w-5 items-center justify-center rounded-full border ${checked ? "border-accent bg-accent text-accent-ink" : "border-white/25"}`}>
          {checked && <CheckIcon size={12} weight="bold" />}
        </span>
      </span>
      <span>
        <span className="block body-4">{title}</span>
        <span className="block caption-5 text-muted">{text}</span>
      </span>
    </label>
  );
}

/** One consent, as a switch. Each must be turned on by the candidate. */
function Toggle({ checked, onChange, label, icon }: { checked: boolean; onChange: (v: boolean) => void; label: string; icon: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 px-4 py-3 transition hover:bg-white/[0.03]">
      <span className={checked ? "text-accent" : "text-faint"}>{icon}</span>
      <span className="flex-1 body-6">
        I agree to <span className="text-white">{label.toLowerCase()}</span>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`relative h-6 w-10 shrink-0 rounded-full transition duration-300 peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${checked ? "bg-accent" : "bg-white/15"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full shadow transition-all duration-300 ${checked ? "left-[18px] bg-accent-ink" : "left-0.5 bg-white"}`} />
      </span>
    </label>
  );
}
