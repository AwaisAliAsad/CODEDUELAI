"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChartLineUp, PlusCircle, ShieldCheck, SignOut, UserCircle } from "@phosphor-icons/react";
import Logo from "./Logo";
import UserAvatar from "./UserAvatar";
import { clearAuth, isRecruiter, User } from "@/lib/api";

const NAV = [
  { label: "Dashboard", href: "/dashboard", icon: ChartLineUp },
  { label: "New interview", href: "/setup", icon: PlusCircle },
  { label: "Profile", href: "/profile", icon: UserCircle },
];
const RECRUITER_NAV = { label: "Integrity review", href: "/recruiter", icon: ShieldCheck };

/**
 * Side menu used on every signed in page.
 * Desktop: fixed on the left (the page gets left padding from globals.css).
 * Mobile: a top bar with a menu button that opens a full height panel.
 */
export default function AppHeader({ user }: { user: User | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  function logout() {
    clearAuth();
    router.push("/");
  }

  const menu = (
    <>
      <nav aria-label="Main" className="flex flex-col gap-1">
        {(isRecruiter(user) ? [...NAV, RECRUITER_NAV] : NAV).map(({ label, href, icon: Icon }, i) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              style={{ transitionDelay: open ? `${Math.min(i * 60, 400)}ms` : "0ms" }}
              className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 title-4 transition duration-300 ease-out ${
                active
                  ? "bg-gradient-to-r from-accent/[0.14] to-transparent text-white"
                  : "text-muted hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent shadow-[0_0_12px_rgba(184,243,107,0.8)]" aria-hidden="true" />}
              <Icon size={20} weight={active ? "fill" : "regular"} className={active ? "text-accent" : ""} />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-2">
        <Link
          href="/profile"
          className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2 transition duration-300 ease-out hover:border-white/20 hover:bg-white/[0.06]"
        >
          <UserAvatar user={user} size={36} />
          <span className="min-w-0">
            <span className="block truncate title-4 text-white">{user?.full_name || "Your profile"}</span>
            <span className="block truncate caption-5 text-muted">{user?.target_role || user?.email || ""}</span>
          </span>
        </Link>
        <button
          onClick={logout}
          className="flex items-center gap-3 rounded-xl px-3 py-2 button-sm text-muted transition duration-300 ease-out hover:bg-surface-2 hover:text-white active:scale-[0.98]"
        >
          <SignOut size={20} />
          Log out
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop side menu */}
      <aside className="app-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 flex-col gap-8 overflow-hidden border-r border-white/[0.08] bg-[#111111]/90 p-4 backdrop-blur-xl lg:flex">
        <div className="pointer-events-none absolute -left-20 -top-20 h-56 w-56 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />
        <div className="relative px-1 pt-1">
          <Logo href="/dashboard" />
        </div>
        <Link
          href="/setup"
          className="relative flex items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 button-sm text-accent-ink shadow-[0_10px_30px_-12px_rgba(184,243,107,0.7)] transition hover:bg-[#C8F78A] active:scale-[0.98]"
        >
          <PlusCircle size={18} weight="bold" /> Start interview
        </Link>
        <p className="relative -mb-6 px-3 caption-3 uppercase tracking-[0.16em] text-faint">Menu</p>
        {menu}
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 px-4 pt-4 lg:hidden">
        <div className="flex items-center justify-between rounded-2xl border border-line bg-surface-1/80 px-4 py-2 backdrop-blur-xl">
          <Logo href="/dashboard" />
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="app-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            className="relative h-10 w-10 rounded-lg"
          >
            <span className={`absolute left-2 right-2 top-1/2 h-0.5 rounded bg-white transition duration-500 ease-out ${open ? "rotate-45" : "-translate-y-1"}`} />
            <span className={`absolute left-2 right-2 top-1/2 h-0.5 rounded bg-white transition duration-500 ease-out ${open ? "-rotate-45" : "translate-y-1"}`} />
          </button>
        </div>
      </header>

      <div
        id="app-menu"
        className={`fixed inset-0 z-30 flex flex-col gap-4 bg-canvas/95 px-4 pb-8 pt-24 backdrop-blur-2xl transition duration-500 ease-out lg:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        {menu}
      </div>
    </>
  );
}
