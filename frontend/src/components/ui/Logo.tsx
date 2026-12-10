import Link from "next/link";

export default function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2" aria-label="CodeDuel AI home">
      <svg viewBox="0 0 64 64" className="h-9 w-9" aria-hidden="true">
        {/* Code brackets around two crossed swords (the duel), with an AI spark above */}
        <g fill="none" stroke="#B8F36B" strokeWidth="5.5" strokeLinejoin="miter">
          <path d="M21 17 H13 L4 36 L13 55 H21" />
          <path d="M43 17 H51 L60 36 L51 55 H43" />
          <path d="M22 52 L41 24" />
          <path d="M42 52 L23 24" />
        </g>
        <g stroke="#B8F36B" strokeWidth="4" strokeLinecap="round">
          <path d="M20 43 L29 49" />
          <path d="M44 43 L35 49" />
        </g>
        <path d="M32 3 L34.4 9.6 L41 12 L34.4 14.4 L32 21 L29.6 14.4 L23 12 L29.6 9.6 Z" fill="#B8F36B" />
      </svg>
      <span className="title-3 text-white">
        CodeDuel <span className="text-accent">AI</span>
      </span>
    </Link>
  );
}
