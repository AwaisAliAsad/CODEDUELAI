import Link from "next/link";

export default function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2" aria-label="CodeDuel AI home">
      <svg viewBox="0 0 64 64" className="h-8 w-8" aria-hidden="true">
        <rect width="64" height="64" rx="16" fill="#B8F36B" />
        <path
          d="M22 22 L12 32 L22 42 M42 22 L52 32 L42 42 M36 18 L28 46"
          stroke="#0B1400"
          strokeWidth="5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="title-3 text-white">
        CodeDuel <span className="text-accent">AI</span>
      </span>
    </Link>
  );
}
