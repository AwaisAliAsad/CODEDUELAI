import Link from "next/link";

export default function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2" aria-label="CodeDuel AI home">
      <svg viewBox="0 0 64 64" className="h-8 w-8" aria-hidden="true">
        <rect width="64" height="64" rx="16" fill="#B8F36B" />
        {/* Two brackets facing off with a spark between them: a code duel */}
        <path
          d="M11 20 L22 32 L11 44 M53 20 L42 32 L53 44"
          stroke="#0B1400"
          strokeWidth="5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M32 25 L34 30 L39 32 L34 34 L32 39 L30 34 L25 32 L30 30 Z" fill="#0B1400" />
      </svg>
      <span className="title-3 text-white">
        CodeDuel <span className="text-accent">AI</span>
      </span>
    </Link>
  );
}
