"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Logo from "@/components/ui/Logo";
import { ButtonLink } from "@/components/ui/Button";

const LINKS = [
  { label: "How it works", href: "#how" },
  { label: "Scoring", href: "#rubric" },
  { label: "FAQ", href: "#faq" },
];

/** Floating, blurred navigation bar with a full height mobile menu. */
export default function Navbar() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <header className="fixed inset-x-0 top-4 z-40 flex justify-center px-4">
        <nav
          aria-label="Main"
          className="flex w-full max-w-3xl items-center justify-between gap-4 rounded-2xl border border-line bg-surface-1/70 px-4 py-2 backdrop-blur-xl"
        >
          <Logo />
          <div className="hidden items-center gap-1 md:flex">
            {LINKS.map((l) => (
              <a key={l.href} href={l.href} className="rounded-lg px-3 py-2 title-4 text-muted transition duration-300 ease-out hover:text-white">
                {l.label}
              </a>
            ))}
          </div>
          <div className="hidden items-center gap-2 md:flex">
            <Link href="/auth" className="rounded-lg px-3 py-2 button-sm text-muted transition duration-300 ease-out hover:text-white">
              Log in
            </Link>
            <ButtonLink href="/auth?mode=signup" size="sm">Start free</ButtonLink>
          </div>

          {/* Menu toggle: two lines that morph into an X */}
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            className="relative h-10 w-10 rounded-lg md:hidden"
          >
            <span className={`absolute left-2 right-2 top-1/2 h-0.5 rounded bg-white transition duration-500 ease-out ${open ? "rotate-45" : "-translate-y-1"}`} />
            <span className={`absolute left-2 right-2 top-1/2 h-0.5 rounded bg-white transition duration-500 ease-out ${open ? "-rotate-45" : "translate-y-1"}`} />
          </button>
        </nav>
      </header>

      <div
        id="mobile-menu"
        className={`fixed inset-0 z-30 bg-canvas/95 px-6 pt-24 backdrop-blur-2xl transition duration-500 ease-out md:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <ul className="flex flex-col gap-2">
          {[...LINKS, { label: "Log in", href: "/auth" }].map((l, i) => (
            <li
              key={l.href}
              style={{ transitionDelay: open ? `${Math.min(i * 60, 400)}ms` : "0ms" }}
              className={`transition duration-500 ease-out ${open ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"}`}
            >
              <a href={l.href} onClick={() => setOpen(false)} className="block py-2 heading-5">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <ButtonLink href="/auth?mode=signup" size="lg" className="mt-8 w-full">
          Start a free mock interview
        </ButtonLink>
      </div>
    </>
  );
}
