"use client";

/** Log in or create an account. */

import { FormEvent, ReactNode, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Logo from "@/components/ui/Logo";
import { Button } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";
import { authApi, saveAuth } from "@/lib/api";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lines Nova "says" on the left panel, one after another. */
const SAMPLE = [
  { subject: "DSA", q: "Tell me how a hash table handles collisions." },
  { subject: "OOP", q: "What is the difference between overloading and overriding?" },
  { subject: "OS", q: "Why can a deadlock happen, and how would you prevent it?" },
  { subject: "DBMS", q: "When would you denormalise a table on purpose?" },
  { subject: "Networks", q: "Walk me through what happens when you type a URL." },
];

const FEATURES = [
  { title: "Spoken interview", text: "Nova asks out loud and listens to your answer." },
  { title: "Follow-up questions", text: "She digs into what you missed, like a real panel." },
  { title: "Scored report", text: "Six criteria, with what to study next." },
];

/* Small inline icons, so the page needs no icon library */
const Icon = {
  user: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0" />,
  mail: <path d="M4 6h16v12H4zM4 7l8 6 8-6" />,
  lock: <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />,
  eye: <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
  eyeOff: <path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
};

function Svg({ children, className = "h-4 w-4" }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

/** 0 to 4: how strong a new password looks. */
function strength(pw: string) {
  let s = 0;
  if (pw.length >= 6) s++;
  if (pw.length >= 10) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}
const STRENGTH = ["Too short", "Weak", "Fair", "Good", "Strong"];
const STRENGTH_COLOR = ["bg-danger", "bg-danger", "bg-[#F5C46B]", "bg-[#9BE36B]", "bg-accent"];

function Field({
  id, label, icon, error, children,
}: { id: string; label: string; icon: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="title-4 text-white/90">{label}</label>
      <div
        className={`group mt-1.5 flex items-center gap-2.5 rounded-xl border bg-surface-2/80 px-3.5 transition duration-200 focus-within:border-accent focus-within:bg-surface-2 focus-within:shadow-[0_0_0_4px_rgba(184,243,107,0.12)] ${
          error ? "border-danger" : "border-line hover:border-white/20"
        }`}
      >
        <span className="text-faint transition group-focus-within:text-accent">{icon}</span>
        {children}
      </div>
      {error && <p className="mt-1.5 caption-5 text-danger">{error}</p>}
    </div>
  );
}

function AuthForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"login" | "signup">(params.get("mode") === "signup" ? "signup" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [loading, setLoading] = useState(false);

  function validate() {
    const e: Record<string, string> = {};
    if (mode === "signup" && name.trim().length < 2) e.name = "Enter your full name.";
    if (!EMAIL_RE.test(email)) e.email = "Enter a valid email address.";
    if (password.length < 6) e.password = "Password must be at least 6 characters.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setServerError("");
    if (!validate()) return;
    setLoading(true);
    try {
      const res = mode === "signup" ? await authApi.signup(name.trim(), email, password) : await authApi.login(email, password);
      saveAuth(res);
      router.push("/dashboard");
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Something went wrong.");
      setLoading(false);
    }
  }

  const input = "auth-input h-12 w-full bg-transparent body-6 text-white placeholder:text-faint focus:outline-none";
  const level = strength(password);

  return (
    <div className="relative w-full max-w-md">
      {/* Glow behind the card */}
      <div className="pointer-events-none absolute -inset-10 -z-10 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />
      <div className="rounded-3xl border border-white/10 bg-gradient-to-b from-surface-1/95 to-[#121212]/95 p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:p-9">
        <div className="relative grid grid-cols-2 rounded-xl border border-line bg-surface-2 p-1" role="tablist">
          {/* Sliding highlight */}
          <span
            className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-white shadow transition-transform duration-300 ease-out"
            style={{ transform: mode === "signup" ? "translateX(100%)" : "translateX(0)" }}
            aria-hidden="true"
          />
          {(["login", "signup"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setErrors({});
                setServerError("");
              }}
              className={`relative z-10 rounded-lg py-2.5 button-sm transition-colors duration-300 ${mode === m ? "text-black" : "text-muted hover:text-white"}`}
            >
              {m === "login" ? "Log in" : "Sign up"}
            </button>
          ))}
        </div>

        <div key={mode} className="auth-fade">
          <h1 className="heading-5 mt-7">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="mt-1.5 body-6 text-muted">
            {mode === "login" ? "Log in to continue practising with Nova." : "Free, and it takes less than a minute."}
          </p>

          <form onSubmit={submit} noValidate className="mt-7 flex flex-col gap-4">
            {mode === "signup" && (
              <Field id="name" label="Full name" icon={<Svg>{Icon.user}</Svg>} error={errors.name}>
                <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hira Siddiqui" autoComplete="name" className={input} />
              </Field>
            )}
            <Field id="email" label="Email" icon={<Svg>{Icon.mail}</Svg>} error={errors.email}>
              <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@university.edu.pk" autoComplete="email" className={input} />
            </Field>
            <Field id="password" label="Password" icon={<Svg>{Icon.lock}</Svg>} error={errors.password}>
              <input
                id="password"
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                className={input}
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="rounded-md p-1 text-faint transition hover:text-white"
                aria-label={show ? "Hide password" : "Show password"}
              >
                <Svg>{show ? Icon.eyeOff : Icon.eye}</Svg>
              </button>
            </Field>

            {mode === "signup" && password && (
              <div className="-mt-1" aria-live="polite">
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} className={`h-1 rounded-full transition-colors duration-300 ${i < level ? STRENGTH_COLOR[level] : "bg-surface-3"}`} />
                  ))}
                </div>
                <p className="mt-1.5 caption-5 text-muted">Password strength: {STRENGTH[level]}</p>
              </div>
            )}

            {serverError && <p className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 caption-2 text-danger">{serverError}</p>}

            <Button type="submit" size="lg" disabled={loading} className="mt-2 h-12 shadow-[0_10px_30px_-10px_rgba(184,243,107,0.6)]">
              {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent-ink/30 border-t-accent-ink" aria-hidden="true" />}
              {loading ? "Please wait" : mode === "login" ? "Log in" : "Create account"}
            </Button>
          </form>

          <p className="mt-6 text-center caption-5 text-muted">
            {mode === "login" ? "New to CodeDuel AI? " : "Already have an account? "}
            <button type="button" onClick={() => setMode(mode === "login" ? "signup" : "login")} className="text-accent hover:underline">
              {mode === "login" ? "Create an account" : "Log in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}

/** The left panel: Nova "asking" sample questions one after another, typed out. */
function NovaShowcase() {
  const [i, setI] = useState(0);
  const [shown, setShown] = useState("");
  const line = SAMPLE[i].q;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(line);
      const t = setTimeout(() => setI((n) => (n + 1) % SAMPLE.length), 4500);
      return () => clearTimeout(t);
    }
    let n = 0;
    setShown("");
    const type = setInterval(() => {
      n++;
      setShown(line.slice(0, n));
      if (n >= line.length) clearInterval(type);
    }, 38);
    const next = setTimeout(() => setI((k) => (k + 1) % SAMPLE.length), line.length * 38 + 2600);
    return () => {
      clearInterval(type);
      clearTimeout(next);
    };
  }, [i, line]);

  const typing = shown.length < line.length;

  return (
    <div className="flex flex-col items-start">
      <div className="relative">
        <div className="pointer-events-none absolute inset-0 -z-10 scale-150 rounded-full bg-accent/15 blur-3xl" aria-hidden="true" />
        <NovaAvatar mood={typing ? "speaking" : "listening"} size={220} />
      </div>

      <div className="mt-8 w-full max-w-lg rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
          </span>
          <span className="caption-5 uppercase tracking-[0.18em] text-accent">Nova · {SAMPLE[i].subject}</span>
        </div>
        <p className="mt-3 min-h-[4.5rem] text-2xl font-semibold leading-snug" aria-live="polite">
          &ldquo;{shown}
          <span className={`ml-0.5 inline-block h-6 w-[2px] translate-y-1 bg-accent ${typing ? "" : "animate-pulse"}`} aria-hidden="true" />
          {!typing && <>&rdquo;</>}
        </p>
        <div className="mt-4 flex gap-1.5" aria-hidden="true">
          {SAMPLE.map((s, k) => (
            <span key={s.subject} className={`h-1 rounded-full transition-all duration-500 ${k === i ? "w-6 bg-accent" : "w-2 bg-white/15"}`} />
          ))}
        </div>
      </div>

      <ul className="mt-8 grid w-full max-w-lg gap-3">
        {FEATURES.map((f) => (
          <li key={f.title} className="flex items-start gap-3">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
              <Svg className="h-3.5 w-3.5">{Icon.check}</Svg>
            </span>
            <span className="body-6">
              <span className="font-medium text-white">{f.title}.</span> <span className="text-muted">{f.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AuthPage() {
  return (
    <main id="main" className="grid min-h-screen bg-[#0b0b0b] lg:grid-cols-[1.05fr_1fr]">
      <section className="auth-grid relative hidden flex-col justify-between overflow-clip border-r border-line bg-surface-1 p-12 lg:flex xl:p-16">
        <div className="pointer-events-none absolute -left-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-accent/10 blur-[120px]" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-48 right-0 h-[26rem] w-[26rem] rounded-full bg-[#56DEC4]/10 blur-[120px]" aria-hidden="true" />
        <div className="relative w-fit">
          <Logo />
        </div>
        <div className="relative">
          <NovaShowcase />
        </div>
        <p className="relative flex items-center gap-2 caption-5 text-faint">
          <Svg className="h-3.5 w-3.5">{Icon.lock}</Svg>
          Your camera video is analysed in the browser and never uploaded.
        </p>
      </section>

      <section className="relative flex flex-col items-center justify-center gap-10 overflow-clip p-4 sm:p-8">
        <div className="pointer-events-none absolute right-[-10rem] top-[-10rem] h-[24rem] w-[24rem] rounded-full bg-accent/[0.07] blur-[110px]" aria-hidden="true" />
        <div className="lg:hidden">
          <Logo />
        </div>
        <Suspense fallback={<div className="skeleton h-96 w-full max-w-md" />}>
          <AuthForm />
        </Suspense>
        <p className="caption-5 text-faint">
          By continuing you agree to our{" "}
          <Link href="/terms" className="text-muted hover:text-white">Terms</Link> and{" "}
          <Link href="/privacy" className="text-muted hover:text-white">Privacy Policy</Link>.
        </p>
      </section>
    </main>
  );
}
