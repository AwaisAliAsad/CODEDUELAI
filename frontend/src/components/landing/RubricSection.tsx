import Reveal from "@/components/ui/Reveal";

// Mirrors backend/app/services/rubric.py
const CRITERIA = [
  { label: "Face presence", weight: 20, group: "Behaviour", note: "Are you in frame and present?" },
  { label: "Eye contact", weight: 15, group: "Behaviour", note: "Head pose from 68 facial landmarks" },
  { label: "Composure", weight: 15, group: "Behaviour", note: "Calm or positive expression" },
  { label: "Concept coverage", weight: 20, group: "Answers", note: "Key ideas mentioned or explained" },
  { label: "Technical accuracy", weight: 15, group: "Answers", note: "Closeness to a curated model answer" },
  { label: "Communication", weight: 15, group: "Answers", note: "Length, structure and fluency" },
];

export default function RubricSection() {
  return (
    <section id="rubric" className="scroll-mt-24 px-4 py-24" aria-labelledby="rubric-title">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <p className="caption-4 text-accent">Scoring</p>
              <h2 id="rubric-title" className="heading-3 mt-2">
                Half how you answer,
                <br />
                half how you show up
              </h2>
            </div>
            <p className="self-end body-3 text-muted">
              Each criterion is scored from 0 to 100 and placed on a four level scale: Beginner, Developing, Competent and
              Strong. Every level has a written descriptor, so your report tells you what to change.
            </p>
          </div>
        </Reveal>

        <Reveal>
          <div className="card mt-12 p-6">
            <div className="flex h-3 overflow-hidden rounded-full" aria-hidden="true">
              {CRITERIA.map((c, i) => (
                <span key={c.label} style={{ width: `${c.weight}%` }} className={`${c.group === "Behaviour" ? "bg-accent" : "bg-white"} ${i ? "border-l-2 border-surface-1" : ""}`} />
              ))}
            </div>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {CRITERIA.map((c) => (
                <li key={c.label} className="flex items-start gap-4 rounded-xl border border-line bg-surface-2 p-4">
                  <span className={`heading-6 tabular-nums ${c.group === "Behaviour" ? "text-accent" : "text-white"}`}>{c.weight}</span>
                  <div>
                    <p className="body-4">{c.label}</p>
                    <p className="caption-5 text-muted">{c.group} · {c.note}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
