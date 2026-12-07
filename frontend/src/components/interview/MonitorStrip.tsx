"use client";

import { AppWindow, ArrowsOut, IdentificationBadge, Microphone, UsersThree, VideoCamera } from "@phosphor-icons/react";
import type { LiveFace } from "@/hooks/useFaceMonitor";
import type { LiveAudio } from "@/hooks/useAudioMonitor";
import type { LiveBrowser } from "@/hooks/useBrowserMonitor";

type Tone = "ok" | "warn" | "bad" | "off";

const TONE: Record<Tone, string> = {
  ok: "border-line text-accent",
  warn: "border-warn/40 text-warn",
  bad: "border-danger/40 text-danger",
  off: "border-line text-faint",
};

interface Props {
  face: LiveFace;
  audio: LiveAudio;
  browser: LiveBrowser;
  accommodated: boolean;
}

/**
 * What is being monitored right now, shown openly to the candidate.
 * Nothing here is hidden: the same status goes to the recruiter's live view.
 */
export default function MonitorStrip({ face, audio, browser, accommodated }: Props) {
  const items: { key: string; icon: React.ReactNode; label: string; tone: Tone }[] = [];

  if (accommodated) {
    items.push({ key: "mode", icon: <VideoCamera size={16} />, label: "Camera and mic off (accessible mode)", tone: "off" });
  } else {
    items.push({
      key: "camera",
      icon: <VideoCamera size={16} />,
      label: face.error ? "Camera issue" : !face.ready ? "Camera starting" : face.faceVisible ? "Camera on" : "Face not visible",
      tone: face.error ? "bad" : !face.ready ? "off" : face.faceVisible ? "ok" : "warn",
    });
    items.push({
      key: "faces",
      icon: <UsersThree size={16} />,
      label: face.faceCount > 1 ? `${face.faceCount} people` : "Only you",
      tone: face.faceCount > 1 ? "bad" : face.ready && !face.error ? "ok" : "off",
    });
    items.push({
      key: "mic",
      icon: <Microphone size={16} />,
      label:
        audio.status === "error" ? "Mic issue" : audio.status === "off" ? "Mic starting" : audio.speech === "other" ? "Other voice heard" : "Mic on",
      tone: audio.status === "error" ? "bad" : audio.status === "off" ? "off" : audio.speech === "other" ? "warn" : "ok",
    });
    if (face.identity !== "off") {
      items.push({
        key: "identity",
        icon: <IdentificationBadge size={16} />,
        label: face.identity === "verified" ? "Identity steady" : face.identity === "mismatch" ? "Identity check" : "Learning your face",
        tone: face.identity === "verified" ? "ok" : face.identity === "mismatch" ? "warn" : "off",
      });
    }
  }
  items.push({
    key: "tab",
    icon: <AppWindow size={16} />,
    label: browser.visible && browser.focused ? "On this tab" : "Away from tab",
    tone: browser.visible && browser.focused ? "ok" : "bad",
  });
  items.push({
    key: "fullscreen",
    icon: <ArrowsOut size={16} />,
    label: browser.fullscreen ? "Full screen" : "Not full screen",
    tone: browser.fullscreen ? "ok" : "warn",
  });

  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Interview monitoring status">
      {items.map((i) => (
        <li key={i.key} className={`flex items-center gap-2 rounded-lg border px-2 py-1 caption-4 transition duration-300 ease-out ${TONE[i.tone]}`}>
          {i.icon}
          <span className={i.tone === "ok" ? "text-muted" : ""}>{i.label}</span>
        </li>
      ))}
      {!accommodated && audio.status === "on" && (
        <li className="ml-auto flex items-center gap-2 caption-5 text-faint" aria-hidden="true">
          Mic level
          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-3">
            <span className="block h-full origin-left rounded-full bg-accent transition-transform duration-200" style={{ transform: `scaleX(${audio.level})` }} />
          </span>
        </li>
      )}
    </ul>
  );
}
