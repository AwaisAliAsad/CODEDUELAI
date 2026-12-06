"use client";

/** Log in or create an account. */

import { FormEvent, Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Logo from "@/components/ui/Logo";
import { Button } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";
import { authApi, saveAuth } from "@/lib/api";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function AuthForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"login" | "signup">(params.get("mode") === "signup" ? "signup" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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

  const field = "mt-1 w-full rounded-xl border bg-surface-2 px-3 py-2 body-6 placeholder:text-faint focus:border-accent focus:outline-none";

  return (
    <div className="card w-full max-w-md p-6 sm:p-8">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface-2 p-1" role="tablist">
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
            className={`rounded-lg py-2 button-sm transition duration-300 ease-out ${mode === m ? "bg-white text-black" : "text-muted hover:text-white"}`}
          >
            {m === "login" ? "Log in" : "Sign up"}
          </button>
        ))}
      </div>

      <h1 className="heading-6 mt-6">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
      <p className="mt-1 body-6 text-muted">{mode === "login" ? "Log in to continue practising with Nova." : "It takes less than a minute."}</p>

      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-4">
        {mode === "signup" && (
          <div>
            <label htmlFor="name" className="title-4">Full name</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hira Siddiqui" className={`${field} ${errors.name ? "border-danger" : "border-line"}`} />
            {errors.name && <p className="mt-1 caption-5 text-danger">{errors.name}</p>}
          </div>
        )}
        <div>
          <label htmlFor="email" className="title-4">Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@university.edu.pk" autoComplete="email" className={`${field} ${errors.email ? "border-danger" : "border-line"}`} />
          {errors.email && <p className="mt-1 caption-5 text-danger">{errors.email}</p>}
        </div>
        <div>
          <label htmlFor="password" className="title-4">Password</label>
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete={mode === "login" ? "current-password" : "new-password"} className={`${field} ${errors.password ? "border-danger" : "border-line"}`} />
          {errors.password && <p className="mt-1 caption-5 text-danger">{errors.password}</p>}
        </div>

        {serverError && <p className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 caption-2 text-danger">{serverError}</p>}

        <Button type="submit" size="lg" disabled={loading}>
          {loading ? "Please wait" : mode === "login" ? "Log in" : "Create account"}
        </Button>
      </form>
    </div>
  );
}

export default function AuthPage() {
  return (
    <main id="main" className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between border-r border-line bg-surface-1 p-12 lg:flex">
        <Logo />
        <div>
          <NovaAvatar mood="speaking" size={160} />
          <p className="heading-5 mt-8 max-w-md">&ldquo;Tell me how a hash table handles collisions.&rdquo;</p>
          <p className="mt-2 body-6 text-muted">Nova, your AI interviewer</p>
        </div>
        <p className="caption-5 text-faint">Your camera video is analysed in the browser and never uploaded.</p>
      </section>
      <section className="flex flex-col items-center justify-center gap-8 p-4">
        <div className="lg:hidden">
          <Logo />
        </div>
        <Suspense fallback={<div className="skeleton h-96 w-full max-w-md" />}>
          <AuthForm />
        </Suspense>
      </section>
    </main>
  );
}
