"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Camera, Check } from "@phosphor-icons/react";
import AppHeader from "@/components/ui/AppHeader";
import UserAvatar from "@/components/ui/UserAvatar";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { authApi, ProfileInput, saveUser } from "@/lib/api";

const EMPTY: ProfileInput = { full_name: "", university: "", degree: "", target_role: "", bio: "" };
const MAX_AVATAR_MB = 2;

export default function ProfilePage() {
  const user = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<ProfileInput>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Always load the latest profile from the server
  useEffect(() => {
    if (!user || loaded) return;
    authApi
      .me()
      .then((u) => {
        saveUser(u);
        setForm({
          full_name: u.full_name,
          university: u.university || "",
          degree: u.degree || "",
          target_role: u.target_role || "",
          bio: u.bio || "",
        });
      })
      .catch((err) => setMessage({ tone: "error", text: err.message }))
      .finally(() => setLoaded(true));
  }, [user, loaded]);

  const set = (key: keyof ProfileInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (form.full_name.trim().length < 2) {
      setMessage({ tone: "error", text: "Enter your full name (at least 2 letters)." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      saveUser(await authApi.updateProfile(form));
      setMessage({ tone: "ok", text: "Profile saved." });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not save the profile." });
    } finally {
      setSaving(false);
    }
  }

  async function onPicture(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_AVATAR_MB * 1024 * 1024) {
      setMessage({ tone: "error", text: `Upload failed. The image is over ${MAX_AVATAR_MB} MB.` });
      return;
    }
    setUploading(true);
    setMessage(null);
    try {
      saveUser(await authApi.uploadAvatar(file));
      setMessage({ tone: "ok", text: "Profile picture updated." });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Upload failed." });
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-4xl px-4 py-8">
        <p className="caption-4 text-accent">Profile</p>
        <h1 className="heading-4 mt-2">Your details</h1>
        <p className="mt-2 body-6 text-muted">Nova uses your first name in the interview. The rest helps you keep track of your goal.</p>

        {message && (
          <p
            role="status"
            className={`mt-6 rounded-xl border px-4 py-3 body-6 ${
              message.tone === "ok" ? "border-accent/40 bg-accent/10 text-accent" : "border-danger/40 bg-danger/10 text-danger"
            }`}
          >
            {message.text}
          </p>
        )}

        <div className="mt-6 grid gap-6 md:grid-cols-[240px_1fr]">
          {/* Picture */}
          <section className="card flex flex-col items-center gap-4 p-6 text-center" aria-labelledby="pic">
            <h2 id="pic" className="sr-only">Profile picture</h2>
            <div className="relative">
              <UserAvatar user={user} size={120} />
              {uploading && <div className="skeleton absolute inset-0 rounded-full" />}
            </div>
            <div>
              <p className="title-3">{user?.full_name}</p>
              <p className="caption-5 text-muted">{user?.email}</p>
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPicture} />
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
              <Camera size={16} />
              {uploading ? "Uploading" : "Change picture"}
            </Button>
            <p className="caption-5 text-faint">JPG, PNG or WebP, up to {MAX_AVATAR_MB} MB</p>
          </section>

          {/* Details */}
          <form onSubmit={save} className="card flex flex-col gap-4 p-6" noValidate>
            {!loaded ? (
              [0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12" />)
            ) : (
              <>
                <Field label="Full name" required>
                  <input value={form.full_name} onChange={set("full_name")} required minLength={2} maxLength={120} className="input" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="University">
                    <input value={form.university} onChange={set("university")} maxLength={160} placeholder="COMSATS University Islamabad" className="input" />
                  </Field>
                  <Field label="Degree">
                    <input value={form.degree} onChange={set("degree")} maxLength={120} placeholder="BS Computer Science" className="input" />
                  </Field>
                </div>
                <Field label="Target role">
                  <input value={form.target_role} onChange={set("target_role")} maxLength={120} placeholder="Backend developer" className="input" />
                </Field>
                <Field label="About you" hint={`${form.bio.length}/500`}>
                  <textarea value={form.bio} onChange={set("bio")} maxLength={500} rows={4} placeholder="What you are preparing for" className="input resize-none" />
                </Field>
                <div className="flex justify-end">
                  <Button type="submit" disabled={saving}>
                    <Check size={16} />
                    {saving ? "Saving" : "Save changes"}
                  </Button>
                </div>
              </>
            )}
          </form>
        </div>

        <PasswordCard />
      </main>
    </>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next.length < 6) {
      setMsg({ tone: "error", text: "New password needs at least 6 characters." });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await authApi.changePassword(current, next);
      setCurrent("");
      setNext("");
      setMsg({ tone: "ok", text: "Password changed." });
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof Error ? err.message : "Could not change the password." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mt-6 flex flex-col gap-4 p-6" noValidate>
      <h2 className="heading-6">Password</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Current password">
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" className="input" />
        </Field>
        <Field label="New password">
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" className="input" />
        </Field>
      </div>
      {msg && <p className={`body-6 ${msg.tone === "ok" ? "text-accent" : "text-danger"}`}>{msg.text}</p>}
      <div className="flex justify-end">
        <Button type="submit" variant="secondary" disabled={busy || !current || !next}>
          {busy ? "Saving" : "Change password"}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="flex items-center justify-between title-4">
        <span>
          {label}
          {required && <span className="text-accent"> *</span>}
        </span>
        {hint && <span className="caption-5 text-faint">{hint}</span>}
      </span>
      {children}
    </label>
  );
}
