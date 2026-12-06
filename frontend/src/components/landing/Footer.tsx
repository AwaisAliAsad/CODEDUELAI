import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Logo from "@/components/ui/Logo";
import { ButtonLink } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";
import Reveal from "@/components/ui/Reveal";

export function FinalCta() {
  return (
    <section className="px-4 py-24">
      <Reveal>
        <div className="card mx-auto flex max-w-4xl flex-col items-center gap-6 p-8 text-center sm:p-12">
          <NovaAvatar size={120} />
          <h2 className="heading-3 max-w-hero">
            Your next interview
            <br />
            starts with this one
          </h2>
          <p className="max-w-md body-6 text-muted">Three questions, about twelve minutes, and a report that tells you what to fix.</p>
          <ButtonLink href="/auth?mode=signup" size="lg">
            Start a free mock interview <ArrowRight size={18} />
          </ButtonLink>
          <p className="caption-5 text-faint">No credit card. Your video never leaves your browser.</p>
        </div>
      </Reveal>
    </section>
  );
}

export default function Footer() {
  return (
    <footer className="border-t border-line px-4 py-12">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Logo />
          <p className="mt-2 caption-5 text-faint">Final year project, BS Computer Science, COMSATS University Islamabad.</p>
        </div>
        <nav aria-label="Footer" className="flex gap-4 caption-2 text-muted">
          <Link href="/privacy" className="hover:text-white">Privacy</Link>
          <Link href="/terms" className="hover:text-white">Terms</Link>
          <Link href="/auth" className="hover:text-white">Log in</Link>
        </nav>
      </div>
    </footer>
  );
}
