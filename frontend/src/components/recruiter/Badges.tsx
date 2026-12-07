import type { FinalReview, RiskBand, Severity } from "@/lib/api";

const BAND_TONE: Record<RiskBand, string> = {
  Low: "border-accent/40 text-accent",
  Moderate: "border-line text-white",
  High: "border-warn/40 text-warn",
  Critical: "border-danger/40 text-danger",
};

/** Risk band label. The band is a prompt to review, never a verdict. */
export function RiskBadge({ band, score }: { band: RiskBand; score?: number }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 caption-3 tabular-nums ${BAND_TONE[band]}`}>
      {band}
      {score !== undefined && <span className="caption-4 opacity-80">{Math.round(score)}</span>}
    </span>
  );
}

const SEVERITY_TONE: Record<Severity, string> = {
  INFO: "text-faint",
  LOW: "text-muted",
  MEDIUM: "text-warn",
  HIGH: "text-danger",
};

export function SeverityText({ severity }: { severity: Severity }) {
  return <span className={`caption-3 ${SEVERITY_TONE[severity]}`}>{severity === "INFO" ? "Info" : severity.charAt(0) + severity.slice(1).toLowerCase()}</span>;
}

const REVIEW_LABEL: Record<FinalReview, string> = { pending: "Needs review", cleared: "Cleared", flagged: "Flagged" };
const REVIEW_TONE: Record<FinalReview, string> = { pending: "text-muted", cleared: "text-accent", flagged: "text-danger" };

export function ReviewText({ status }: { status: FinalReview }) {
  return <span className={`caption-3 ${REVIEW_TONE[status]}`}>{REVIEW_LABEL[status]}</span>;
}

export function LiveDot({ online }: { online: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 caption-4 text-muted">
      <span className={`h-2 w-2 rounded-full ${online ? "bg-accent" : "bg-surface-3"}`} />
      {online ? "Live" : "Offline"}
    </span>
  );
}
