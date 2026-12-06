"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SignOut } from "@phosphor-icons/react";
import Logo from "./Logo";
import { clearAuth, User } from "@/lib/api";

const NAV = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "New interview", href: "/setup" },
];

/** Floating top bar used on every signed in page. */
export default function AppHeader({ user }: { user: User | null }) {
  const pathname = usePathname();
  const router = useRouter();

  return (
    <header className="sticky top-0 z-30 px-4 pt-4">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-2xl border border-line bg-surface-1/80 px-4 py-2 backdrop-blur-xl">
        <Logo href="/dashboard" />
        <nav className="hidden items-center gap-1 sm:flex" aria-label="Main">
          {NAV.map((item) => {
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-lg px-3 py-2 title-4 transition duration-300 ease-out ${
                  active ? "bg-surface-3 text-white" : "text-muted hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2">
          {user && <span className="hidden caption-2 text-muted md:inline">{user.full_name}</span>}
          <button
            onClick={() => {
              clearAuth();
              router.push("/");
            }}
            className="flex items-center gap-2 rounded-lg px-3 py-2 button-sm text-muted transition duration-300 ease-out hover:bg-surface-3 hover:text-white"
          >
            <SignOut size={16} />
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}
