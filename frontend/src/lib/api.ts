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
  created_at: string;
}

export interface ChatMessage {
  speaker: "AI" | "You";
  text: string;
  kind: string; // greeting | question | weak_concept | followup | ack | hint | repeat | transition | closing | answer | nudge | integrity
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

export type IntegrityKind =
  | "tab_switch" | "screenshot" | "copy" | "paste" | "devtools"
  | "multiple_faces" | "looking_away" | "frequent_glances";

export interface IntegrityEvent {
  kind: string;
  label: string;
  reason: string;
  seconds_away: number | null;
  penalty: number;
  at: string;
}

export interface Report {
  session_id: number;
  topic: string;
  difficulty: string;
  status: string;
  total_score: number;
  rubric_score: number;
  integrity: { penalty: number; cap: number; events: IntegrityEvent[] };
  behaviour_score: number;
  answer_score: number;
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
    rules: { kind: string; label: string; penalty: number; reason: string }[];
  };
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
  integrity: (id: string | number, kind: IntegrityKind, duration_ms = 0) =>
    request<{ penalty: number; logged: boolean }>(`/api/interview/session/${id}/integrity`, post({ kind, duration_ms })),
  report: (id: string | number) => request<Report>(`/api/interview/session/${id}/report`),
  rubric: () => request<Rubric>("/api/interview/rubric"),
};
