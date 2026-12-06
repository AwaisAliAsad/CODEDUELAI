import Reveal from "@/components/ui/Reveal";

const STEPS = [
  { n: "01", title: "Pick a subject and level", body: "Choose from DSA, OOP, OS, DBMS, networks or system design, at easy, medium or hard." },
  { n: "02", title: "Talk it through with Nova", body: "Answer out loud. Nova reacts, asks follow ups, gives hints when you ask and keeps the conversation moving." },
  { n: "03", title: "Read your rubric report", body: "See your score on six criteria, the concepts you covered and missed, model answers and what to study next." },
];

export default function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-24 px-4 py-24" aria-labelledby="how-title">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <p className="caption-4 text-accent">How it works</p>
          <h2 id="how-title" className="heading-3 mt-2">Three steps, about twelve minutes</h2>
        </Reveal>
        <ol className="mt-12 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 100}>
              <li className="card h-full p-6">
                <span className="heading-5 tabular-nums text-accent">{s.n}</span>
                <h3 className="title-2 mt-4">{s.title}</h3>
                <p className="mt-2 body-6 text-muted">{s.body}</p>
              </li>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
