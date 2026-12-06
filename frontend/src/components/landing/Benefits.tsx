import { ArrowsClockwise, BookOpenText, CalendarCheck, EyeSlash, Smiley } from "@phosphor-icons/react/dist/ssr";
import Reveal from "@/components/ui/Reveal";

const BENEFITS = [
  {
    icon: CalendarCheck,
    title: "Practise whenever you want",
    body: "No partner to schedule and no senior to chase. Nova is ready at 2 am the night before your interview.",
  },
  {
    icon: ArrowsClockwise,
    title: "Follow ups like a real panel",
    body: "Miss a key concept and Nova digs in with up to two targeted follow up questions, then moves on.",
  },
  {
    icon: BookOpenText,
    title: "Feedback you can trust",
    body: "Hints and study tips are retrieved from 216 curated concept notes, so nothing is invented on the spot.",
  },
  {
    icon: Smiley,
    title: "Presence counts, like in real life",
    body: "Face presence, eye contact and composure make up half your score, measured live while you talk.",
  },
  {
    icon: EyeSlash,
    title: "Private by design",
    body: "Face analysis runs inside your browser. Only percentages reach our server, never your video.",
  },
];

export default function Benefits() {
  return (
    <section className="px-4 py-24" aria-labelledby="benefits">
      <div className="mx-auto max-w-6xl">
        <Reveal>
          <div className="grid gap-8 md:grid-cols-2">
            <div>
              <p className="caption-4 text-accent">The problem</p>
              <h2 id="benefits" className="heading-3 mt-2">
                Mock interviews are hard to get
                <br />
                and feedback is vague
              </h2>
            </div>
            <p className="self-end body-3 text-muted">
              Most students practise alone with a list of questions and never hear how their answer sounds. CodeDuel AI
              gives you a spoken interview with real follow ups and a report that explains every point.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {BENEFITS.map((b, i) => (
            <Reveal key={b.title} delay={i * 80}>
              <div className="card h-full p-6 transition duration-300 ease-out hover:bg-surface-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-3 text-accent">
                  <b.icon size={20} />
                </span>
                <h3 className="title-2 mt-4">{b.title}</h3>
                <p className="mt-2 body-6 text-muted">{b.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
