/**
 * All calls to the FastAPI backend live here.
 * Pages import `authApi` / `interviewApi` and the types below.
 */

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ---------------------------------------------------------------- types

export interface User {
  id: number;
  full_name: string;
  email: string;
  role: string;
  university: string | null;
  degree: string | null;
  target_role: string | null;
  bio: string | null;
  avatar_url: string | null;
  created_at: string;
}

export interface ProfileInput {
  full_name: string;
  university: string;
  degree: string;
  target_role: string;
  bio: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Session {
  session_id: number;
  topic: string;
  difficulty: string;
  question_count: number;
  estimated_minutes: number;
  status: "planned" | "in_progress" | "completed";
  total_score: number | null;
  behaviour_weight: number; // points out of 100 for behaviour; the rest is answers
  created_at: string;
  consent_given: boolean;
  monitoring_mode: "full" | "accommodated" | null;
  liveness_status: string | null;
}

export interface ChatMessage {
  speaker: "AI" | "You";
  text: string;
  kind: string; // greeting | question | weak_concept | followup | ack | hint | repeat | transition | closing | answer | nudge | integrity | verify
  concept?: string | null; // the weak concept a follow up is about
}

export interface ChatState {
  mode: "answering" | "followup" | "done";
  question_index: number;
  total: number;
  question_id: number | null;
  prompt: string;
}

export interface AnswerScores {
  concept_score: number;
  similarity_score: number;
  communication_score: number;
  covered_concepts: string[];
  missing_concepts: string[];
}

export interface ChatTurn {
  messages: ChatMessage[];
  state: ChatState;
  evaluation?: AnswerScores | null;
}

export interface FacialMetrics {
  face_presence_pct: number;
  eye_contact_pct: number;
  engagement_pct: number;
  total_samples: number;
}

export interface CriterionResult {
  key: string;
  group: "behaviour" | "answer";
  label: string;
  weight: number;
  score: number;
  points: number;
  level: string;
  level_index: number;
  descriptor: string;
}

export interface QuestionResult {
  question_id: number;
  prompt: string;
  reference_answer: string;
  answered: boolean;
  answers: { text: string; is_followup: boolean }[];
  covered_concepts: string[];
  missing_concepts: string[];
  concept: number;
  accuracy: number;
  clarity: number;
}

export type Severity = "INFO" | "LOW" | "MEDIUM" | "HIGH";
export type RiskBand = "Low" | "Moderate" | "High" | "Critical";

/** One deduction line in the candidate report. */
export interface IntegrityEvent {
  kind: string;
  label: string;
  reason: string;
  severity: Severity;
  seconds_away: number | null;
  penalty: number;
  dismissed: boolean;
  technical: boolean;
  at: string;
}

/** Event sent by the browser monitors (see backend services/integrity/catalog.py). */
export interface IntegrityEventIn {
  event_type: string;
  duration_ms?: number;
  confidence?: number;
  evidence?: Record<string, string | number | boolean>;
}

export interface ConsentIn {
  mode: "full" | "accommodated";
  camera: boolean;
  microphone: boolean;
  browser_monitoring: boolean;
  accommodation_reason?: string;
}

export type DeviceStatus = "on" | "off" | "error" | "accommodated";

export interface Heartbeat {
  camera: DeviceStatus;
  face_present: boolean;
  face_count: number;
  looking_at_screen: boolean;
  microphone: DeviceStatus;
  speech: "silent" | "candidate" | "other" | "unknown";
  visible: boolean;
  focused: boolean;
  fullscreen: boolean;
  identity: "verified" | "pending" | "mismatch" | "off";
  behaviour_score: number;
}

export interface Report {
  session_id: number;
  topic: string;
  difficulty: string;
  status: string;
  total_score: number;
  rubric_score: number;
  integrity: { penalty: number; cap: number; events: IntegrityEvent[] };
  accommodated: boolean;
  behaviour_score: number;
  answer_score: number;
  behaviour_weight?: number; // the split this interview was scored with
  answer_weight?: number;
  criteria: CriterionResult[];
  questions: QuestionResult[];
  feedback: {
    summary: string;
    strengths: string[];
    improvements: { concept: string; tip: string }[];
    behaviour_tip: string;
  };
  warnings: string[];
  transcript: ChatMessage[];
  created_at: string;
  ended_at: string | null;
}

export interface Rubric {
  levels: { name: string; min: number }[];
  behaviour_weight: number;
  answer_weight: number;
  min_behaviour_weight?: number;
  max_behaviour_weight?: number;
  criteria: {
    key: string;
    group: "behaviour" | "answer";
    label: string;
    weight: number;
    measures: string;
    why: string;
    levels: string[];
  }[];
  integrity: {
    grace_seconds: number;
    free_gaze_warnings: number;
    cap: number;
    retention_days: number;
    consent_version: string;
    events: CatalogEntry[];
  };
}

export interface CatalogEntry {
  type: string;
  category: string;
  severity: Severity;
  max_conf: number;
  deduction: number;
  dedupe_s: number;
  label: string;
  description: string;
}

// ---------------------------------------------------------------- recruiter

/** Event as the recruiter sees it, with its evidence. */
export interface ReviewEvent {
  event_id: string;
  interview_id: number;
  candidate_id: number;
  event_type: string;
  category: string;
  severity: Severity;
  confidence: number;
  label: string;
  description: string;
  timestamp: string;
  last_seen: string | null;
  duration_ms: number;
  occurrences: number;
  penalty: number;
  review_status: "open" | "investigate" | "dismissed";
  evidence_ref: string;
  evidence?: Record<string, unknown> | null;
  review_note?: string | null;
  reviewed_at?: string | null;
}

export interface LiveStatus extends Partial<Heartbeat> {
  online: boolean;
  seconds_since_heartbeat: number | null;
}

export interface RiskSummary {
  score: number;
  band: RiskBand;
  evidence_confidence: number;
}

export interface RiskDetail extends RiskSummary {
  categories: Record<string, { points: number; events: number }>;
  active_categories: string[];
  correlation_multiplier: number;
  capped_by: string | null;
  bands: { name: RiskBand; min: number }[];
}

export type FinalReview = "pending" | "cleared" | "flagged";

export interface ReviewSummary {
  interview_id: number;
  candidate: { id: number; name: string; email: string };
  topic: string;
  difficulty: string;
  status: Session["status"];
  monitoring_mode: "full" | "accommodated";
  total_score: number | null;
  risk: RiskSummary;
  open_events: number;
  review_status: FinalReview;
  live: LiveStatus;
  created_at: string;
  ended_at: string | null;
}

export interface ReviewDetail extends ReviewSummary {
  risk_detail: RiskDetail;
  events: ReviewEvent[];
  consent: { given_at: string | null; version: string | null; mode: string; accommodation_reason: string | null; liveness: string };
  review_notes: string | null;
  scores: { total: number; rubric: number; behaviour: number; answers: number; deduction: number };
}

// ---------------------------------------------------------------- auth storage

const TOKEN_KEY = "codeduel_token";
const USER_KEY = "codeduel_user";

export function saveAuth(data: AuthResponse) {
  localStorage.setItem(TOKEN_KEY, data.access_token);
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
}

/** Save the updated user and tell the sidebar to refresh. */
export function saveUser(user: User) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event("codeduel:user"));
}

/** Backend file paths such as /uploads/avatars/1.png become full URLs. */
export function assetUrl(path: string | null): string | null {
  if (!path) return null;
  return path.startsWith("http") ? path : `${API_BASE}${path}`;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_KEY);
  return raw ? (JSON.parse(raw) as User) : null;
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

// ---------------------------------------------------------------- request helper

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = options.body instanceof FormData ? {} : { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new Error("Cannot reach the server. Check that the backend is running on port 8000.");
  }

  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth")) {
    clearAuth();
    window.location.href = "/auth";
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = Array.isArray(err.detail) ? err.detail[0]?.msg : err.detail;
    throw new Error(detail || "Request failed. Please try again.");
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const post = (body?: unknown): RequestInit => ({ method: "POST", body: body ? JSON.stringify(body) : undefined });
const put = (body: unknown): RequestInit => ({ method: "PUT", body: JSON.stringify(body) });

// ---------------------------------------------------------------- endpoints

export const authApi = {
  signup: (full_name: string, email: string, password: string) =>
    request<AuthResponse>("/api/auth/signup", post({ full_name, email, password })),
  login: (email: string, password: string) => request<AuthResponse>("/api/auth/login", post({ email, password })),
  me: () => request<User>("/api/auth/me"),
  updateProfile: (data: ProfileInput) => request<User>("/api/auth/me", put(data)),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<User>("/api/auth/me/avatar", { method: "POST", body: form });
  },
  changePassword: (current_password: string, new_password: string) =>
    request<void>("/api/auth/me/password", put({ current_password, new_password })),
};

export const interviewApi = {
  setup: (topic: string, difficulty: string, question_count: number) =>
    request<Session>("/api/interview/setup", post({ topic, difficulty, question_count })),
  list: () => request<Session[]>("/api/interview/sessions"),
  get: (id: string | number) => request<Session>(`/api/interview/session/${id}`),
  start: (id: string | number) => request<ChatTurn>(`/api/interview/session/${id}/start`, post()),
  chat: (id: string | number, message: string) =>
    request<ChatTurn>(`/api/interview/session/${id}/chat`, post({ message })),
  finish: (id: string | number, metrics: FacialMetrics) =>
    request<Session>(`/api/interview/session/${id}/finish`, post(metrics)),
  setWeights: (id: string | number, behaviour_weight: number) =>
    request<Session>(`/api/interview/session/${id}/weights`, post({ behaviour_weight })),
  consent: (id: string | number, data: ConsentIn) => request<Session>(`/api/interview/session/${id}/consent`, post(data)),
  event: (id: string | number, data: IntegrityEventIn) =>
    request<{ logged: boolean; penalty: number; merged?: boolean; severity?: Severity }>(`/api/interview/session/${id}/events`, post(data)),
  heartbeat: (id: string | number, data: Heartbeat) => request<{ ok: boolean }>(`/api/interview/session/${id}/heartbeat`, post(data)),
  liveness: (id: string | number, status: "passed" | "failed" | "skipped", details: Record<string, string | number | boolean> = {}) =>
    request<Session>(`/api/interview/session/${id}/liveness`, post({ status, details })),
  report: (id: string | number) => request<Report>(`/api/interview/session/${id}/report`),
  rubric: () => request<Rubric>("/api/interview/rubric"),
  aiStatus: () => request<{ interviewer: string; provider: string | null; voice: "cloud" | "openai" | "browser"; stt?: "whisper" | "browser" }>("/api/interview/ai-status"),
  /** Whisper's text for one recorded answer; throws when the server cannot transcribe (keep the browser's text). */
  async transcribe(audio: Blob, hint: string): Promise<string> {
    const form = new FormData();
    form.append("file", audio, audio.type.includes("mp4") ? "answer.mp4" : "answer.webm");
    form.append("hint", hint.slice(0, 400));
    const res = await fetch(`${API_BASE}/api/interview/transcribe`, {
      method: "POST",
      headers: { Authorization: `Bearer ${getToken() ?? ""}` },
      body: form,
    });
    if (!res.ok) throw new Error(`transcribe ${res.status}`);
    return ((await res.json()) as { text: string }).text;
  },
  /** Voices the candidate can choose for Nova (empty: the browser's own voice is used). */
  voices: () =>
    request<{
      voices: { id: string; name: string; description: string }[];
      default: string | null;
      studio?: { available: boolean; note: string };
    }>("/api/interview/voices"),
  /** Nova's natural voice for one line; throws when the server has no voice, so the browser voice is used. */
  async voice(text: string, voice?: string | null): Promise<ArrayBuffer> {
    const res = await fetch(`${API_BASE}/api/interview/voice`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken() ?? ""}` },
      body: JSON.stringify({ text, voice: voice || undefined }),
    });
    if (!res.ok) throw new Error(`voice ${res.status}`);
    return res.arrayBuffer();
  },
};

export const recruiterApi = {
  list: (filters: { band?: string; review_status?: string } = {}) => {
    const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]).toString();
    return request<ReviewSummary[]>(`/api/recruiter/sessions${q ? `?${q}` : ""}`);
  },
  detail: (id: string | number) => request<ReviewDetail>(`/api/recruiter/sessions/${id}`),
  reviewEvent: (eventId: string, status: ReviewEvent["review_status"], note?: string) =>
    request<ReviewEvent>(`/api/recruiter/events/${eventId}`, { method: "PATCH", body: JSON.stringify({ status, note }) }),
  reviewSession: (id: string | number, status: FinalReview, notes?: string) =>
    request<{ review_status: FinalReview; review_notes: string | null }>(`/api/recruiter/sessions/${id}/review`, {
      method: "PATCH",
      body: JSON.stringify({ status, notes }),
    }),
  /** Downloads the integrity report as a file. */
  async export(id: string | number, format: "json" | "csv") {
    const res = await fetch(`${API_BASE}/api/recruiter/sessions/${id}/export?format=${format}`, {
      headers: { Authorization: `Bearer ${getToken() ?? ""}` },
    });
    if (!res.ok) throw new Error("Export failed. Try again.");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `integrity-report-interview-${id}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  },
};

export const isRecruiter = (user: User | null) => !!user && ["recruiter", "admin"].includes(user.role);
