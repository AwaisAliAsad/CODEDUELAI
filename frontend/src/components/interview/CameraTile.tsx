"use client";

import { RefObject } from "react";
import { Eye, Smiley, User, VideoCameraSlash } from "@phosphor-icons/react";
import type { FacialMetrics } from "@/lib/api";
import type { LiveFace } from "@/hooks/useFaceMonitor";

interface Props {
  videoRef: RefObject<HTMLVideoElement>;
  live: LiveFace;
  metrics: FacialMetrics;
  liveScore: number;
  compact?: boolean;
  /** Fill the parent (the interview stage) instead of keeping a fixed aspect ratio. */
  fill?: boolean;
}

/** The candidate's own camera with live behaviour signals on top. */
export default function CameraTile({ videoRef, live, metrics, liveScore, compact = false, fill = false }: Props) {
  const shape = fill ? "h-full" : compact ? "aspect-[4/3]" : "aspect-video";
  const status = live.error
    ? { text: "Camera off", tone: "text-danger" }
    : !live.ready
    ? { text: "Starting camera", tone: "text-muted" }
    : live.faceCount > 1
    ? { text: `${live.faceCount} people detected`, tone: "text-danger" }
    : !live.faceVisible
    ? { text: "Face not visible", tone: "text-warn" }
    : live.lookingAtScreen
    ? { text: "Good eye contact", tone: "text-accent" }
    : { text: live.eyesAway ? "Eyes off the screen" : "Look at the screen", tone: "text-warn" };

  return (
    <div className={`relative overflow-hidden bg-surface-2 ${fill ? "h-full w-full" : "rounded-2xl border border-line"}`}>
      {live.error ? (
        <div className={`flex ${shape} flex-col items-center justify-center gap-2 p-4 pt-10 text-center`}>
          <VideoCameraSlash size={28} className="text-danger" />
          <p className="caption-2 text-muted">{live.error}</p>
        </div>
      ) : (
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`${shape} w-full -scale-x-100 bg-black object-cover`}
        />
      )}

      <div className={`absolute flex items-center gap-2 ${fill ? "bottom-4 left-4" : "left-2 top-2"} rounded-lg bg-black/70 px-2 py-1 backdrop-blur`}>
        <span className={`h-2 w-2 rounded-full ${live.faceCount > 1 ? "bg-danger" : live.faceVisible ? "bg-accent" : "bg-warn"}`} />
        <span className={`caption-3 ${status.tone}`}>{status.text}</span>
      </div>

      {!compact && !fill && (
        <div className="grid grid-cols-4 gap-2 border-t border-line bg-surface-1 p-2">
          <Signal icon={<User size={14} />} label="Presence" value={metrics.face_presence_pct} />
          <Signal icon={<Eye size={14} />} label="Eye contact" value={metrics.eye_contact_pct} />
          <Signal icon={<Smiley size={14} />} label="Composure" value={metrics.engagement_pct} />
          <div className="rounded-lg bg-surface-3 p-2 text-center">
            <p className="caption-5 text-muted">Behaviour</p>
            <p className="body-4 tabular-nums text-accent">{liveScore}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Signal({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg bg-surface-2 p-2 text-center">
      <p className="flex items-center justify-center gap-1 caption-5 text-muted">
        {icon}
        <span className="hidden sm:inline">{label}</span>
      </p>
      <p className="body-4 tabular-nums">{value}%</p>
    </div>
  );
}
