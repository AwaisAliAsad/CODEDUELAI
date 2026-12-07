"use client";

import { useState } from "react";
import { AppWindow, Database, Microphone, ShieldCheck, VideoCamera, Wheelchair } from "@phosphor-icons/react";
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

  return (
    <section className="card flex flex-col gap-6 p-6" aria-labelledby="consent-title">
      <div>
        <p className="flex items-center gap-2 caption-4 text-accent">
          <ShieldCheck size={16} /> Before you start
        </p>
        <h2 id="consent-title" className="heading-6 mt-2">How this interview is monitored</h2>
        <p className="mt-2 body-6 text-muted">
          Monitoring keeps the interview fair. Nothing starts until you agree, and nothing is hidden: you see the same
          status the recruiter sees.
        </p>
      </div>

      <dl className="grid gap-4 xl:grid-cols-2">
        <Info icon={<VideoCamera size={18} />} title="Camera">
          Whether your face is visible, how many people are in view, head and eye direction, and whether the same person
          stays in front of the camera. Analysed in your browser only.
        </Info>
        <Info icon={<Microphone size={18} />} title="Microphone">
          Whether speech is heard while your lips are still, which can mean another voice. Your accent, words and way of
          speaking are never judged. Voice answers are turned into text by your browser&apos;s speech service.
        </Info>
        <Info icon={<AppWindow size={18} />} title="Browser">
          Leaving this tab or window, leaving full screen, the interview open twice, and copy, paste or screenshot keys.
          Other apps, other tabs and your screen cannot be seen. Keystrokes are never recorded.
        </Info>
        <Info icon={<Database size={18} />} title="What is stored and why">
          Event records (type, time, duration, confidence) and behaviour percentages, so a recruiter can review them.
          No video, audio or images are stored. Records are deleted after {retentionDays} days.
        </Info>
      </dl>

      <p className="rounded-xl border border-line bg-surface-2 p-3 caption-2 text-muted">
        Monitoring raises signals for a person to review. It never decides on its own that you cheated, and a camera or
        microphone failure is recorded as a technical issue, not as cheating.
      </p>

      <fieldset className="flex flex-col gap-2">
        <legend className="title-4">Choose how to take part</legend>
        <ModeOption checked={mode === "full"} onChange={() => setMode("full")} title="Standard interview" text="Camera, microphone and browser monitoring." />
        <ModeOption
          checked={mode === "accommodated"}
          onChange={() => setMode("accommodated")}
          title="Accessible option"
          text="For an accessibility need or a device without camera or microphone. Only browser activity is monitored and a recruiter reviews your interview."
          icon={<Wheelchair size={18} />}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="title-4">Your consent</legend>
        {mode === "full" && (
          <>
            <Check checked={camera} onChange={setCamera} label="I agree to camera monitoring as described above." />
            <Check checked={microphone} onChange={setMicrophone} label="I agree to microphone monitoring as described above." />
          </>
        )}
        <Check checked={browser} onChange={setBrowser} label="I agree to browser activity monitoring as described above." />
        {mode === "accommodated" && (
          <label className="mt-2 flex flex-col gap-1">
            <span className="body-5">Why can&apos;t you use a camera or microphone?</span>
            <span className="caption-5 text-muted">Seen only by the recruiter reviewing this interview. Stored encrypted.</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={2}
              className="mt-1 resize-none rounded-xl border border-line bg-surface-2 px-3 py-2 body-6 placeholder:text-faint focus:border-accent focus:outline-none"
              placeholder="For example: I use a screen reader, or my laptop has no working camera"
            />
          </label>
        )}
      </fieldset>

      {error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 caption-2 text-danger">{error}</p>}

      <Button
        onClick={() =>
          onSubmit({ mode, camera: mode === "full" && camera, microphone: mode === "full" && microphone, browser_monitoring: browser, accommodation_reason: mode === "accommodated" ? reason.trim() : undefined })
        }
        disabled={!ready || saving}
      >
        {saving ? "Saving consent" : mode === "full" ? "Agree and turn on camera" : "Agree and continue"}
      </Button>
    </section>
  );
}

function Info({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2 p-4">
      <dt className="flex items-center gap-2 title-4 text-white">
        <span className="text-accent">{icon}</span>
        {title}
      </dt>
      <dd className="mt-2 caption-2 text-muted">{children}</dd>
    </div>
  );
}

function ModeOption({ checked, onChange, title, text, icon }: { checked: boolean; onChange: () => void; title: string; text: string; icon?: React.ReactNode }) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 transition duration-300 ease-out ${
        checked ? "border-accent/60 bg-accent/5" : "border-line hover:bg-surface-2"
      }`}
    >
      <input type="radio" name="mode" checked={checked} onChange={onChange} className="mt-1 h-4 w-4 accent-[#B8F36B]" />
      <span>
        <span className="flex items-center gap-2 body-5">
          {title} {icon && <span className="text-muted">{icon}</span>}
        </span>
        <span className="caption-5 text-muted">{text}</span>
      </span>
    </label>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 body-6">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-[#B8F36B]" />
      {label}
    </label>
  );
}
