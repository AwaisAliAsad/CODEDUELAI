import { ArrowRight, Microphone } from "@phosphor-icons/react/dist/ssr";
import { ButtonLink } from "@/components/ui/Button";
import NovaAvatar from "@/components/interview/NovaAvatar";

export default function Hero() {
  return (
    <section className="px-4 pb-16 pt-32 sm:pt-40">
      <div className="mx-auto flex max-w-6xl flex-col items-center text-center">
        <span className="chip">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Spoken mock interviews for CS students
        </span>

        <h1 className="heading-1 hero-gradient-text mt-6 max-w-hero">
          Practise tech interviews
          <br />
          with an AI that listens
        </h1>

        <p className="mt-6 max-w-hero body-3 text-muted">
          Nova asks you real DSA, OOP, OS, DBMS, networking and system design questions out loud, follows up when you
          miss a concept, and scores you on a published rubric.
        </p>

        <div className="mt-8 flex flex-col items-center gap-4 sm:flex-row">
          <ButtonLink href="/auth?mode=signup" size="lg">
            Start a free mock interview <ArrowRight size={18} />
          </ButtonLink>
          <p className="caption-2 text-muted">No credit card. Your video never leaves your browser.</p>
        </div>

        <p className="mt-8 caption-4 text-faint">54 curated questions · 6 core subjects · 216 concept notes · 6 criteria rubric</p>

        {/* Product preview */}
        <div className="mt-12 w-full max-w-5xl rounded-3xl border border-line bg-surface-1 p-2 text-left">
          <div className="grid gap-2 md:grid-cols-5">
            <div className="flex flex-col items-center justify-center gap-4 rounded-2xl bg-surface-2 p-8 md:col-span-3">
              <div className="flex w-full justify-between">
                <span className="title-4">Nova</span>
                <span className="chip border-accent/60 text-accent">Speaking</span>
              </div>
              <NovaAvatar mood="speaking" size={160} />
              <p className="max-w-sm text-center body-5">
                Good start. If a parent reference holds a child object, which method runs and why?
              </p>
            </div>
            <div className="flex flex-col gap-2 rounded-2xl bg-surface-2 p-4 md:col-span-2">
              <p className="title-4">Live transcript</p>
              <Bubble ai label="Question">Explain compile time and runtime polymorphism with an example.</Bubble>
              <Bubble>Overloading is resolved by the compiler, like two add methods with different parameters.</Bubble>
              <Bubble ai label="Follow up">If a parent reference holds a child object, which method runs and why?</Bubble>
              <div className="mt-auto flex items-center gap-2 rounded-xl border border-dashed border-accent/60 px-3 py-2">
                <Microphone size={16} className="text-accent" weight="fill" />
                <span className="caption-2 text-muted">The child&apos;s overridden method, because of dynamic dis</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Bubble({ children, ai = false, label }: { children: React.ReactNode; ai?: boolean; label?: string }) {
  return (
    <div className={`max-w-[90%] rounded-2xl px-3 py-2 ${ai ? "self-start border border-line bg-surface-3" : "self-end bg-accent text-accent-ink"}`}>
      {label && <p className="caption-3 text-accent">{label}</p>}
      <p className="caption-2">{children}</p>
    </div>
  );
}
