import Link from "next/link";
import Logo from "@/components/ui/Logo";

/** Shared layout for the short privacy and terms pages. */
export default function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-12">
      <Logo />
      <h1 className="heading-4 mt-12">{title}</h1>
      <div className="mt-6 flex flex-col gap-4 body-6 text-muted">{children}</div>
      <Link href="/" className="mt-12 inline-block button-sm text-accent hover:underline">Back to home</Link>
    </main>
  );
}
