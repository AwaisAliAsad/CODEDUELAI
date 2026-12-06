import { Plus } from "@phosphor-icons/react/dist/ssr";
import Reveal from "@/components/ui/Reveal";

export const FAQS = [
  {
    q: "Is Nova a real person?",
    a: "No. Nova is an AI interviewer. She speaks with your browser's voice, listens through speech recognition and decides what to say next from a curated knowledge base.",
  },
  {
    q: "Does CodeDuel AI use ChatGPT or another LLM API?",
    a: "No. Follow ups, hints and feedback are retrieved from our own vector knowledge base (RAG) with a local embedding model. A small model running on our own server only rewords Nova's small talk so she sounds natural. No external AI API is called.",
  },
  {
    q: "Is my camera video recorded or uploaded?",
    a: "No. Face detection runs inside your browser with Face-API.js. Only three percentages are sent to the server: presence, eye contact and composure.",
  },
  {
    q: "Why is behaviour worth half the score?",
    a: "In real interviews, how you present matters as much as what you know. Presence, eye contact and composure together make up 50 of the 100 points.",
  },
  {
    q: "Which subjects are covered?",
    a: "Data structures and algorithms, object oriented programming, operating systems, databases, computer networks and system design, each at three levels.",
  },
  {
    q: "What if I don't know an answer?",
    a: "Say so, or ask for a hint. Nova gives a short pointer and moves on. Skipped questions score 0 for the answer criteria.",
  },
  {
    q: "Which browser should I use?",
    a: "Chrome or Edge on a laptop work best, because they support voice input. On other browsers you can type your answers instead.",
  },
  {
    q: "Is it free?",
    a: "Yes, while CodeDuel AI is a university final year project. You only need an account to save your reports.",
  },
];

export default function Faq() {
  return (
    <section id="faq" className="scroll-mt-24 px-4 py-24" aria-labelledby="faq-title">
      <div className="mx-auto grid max-w-6xl gap-12 md:grid-cols-[1fr_2fr]">
        <Reveal>
          <p className="caption-4 text-accent">FAQ</p>
          <h2 id="faq-title" className="heading-3 mt-2">Questions students ask</h2>
        </Reveal>
        <Reveal>
          <div className="flex flex-col gap-2">
            {FAQS.map((f) => (
              <details key={f.q} className="card group p-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 title-3">
                  {f.q}
                  <Plus size={18} className="shrink-0 text-muted transition duration-500 ease-out group-open:rotate-45" />
                </summary>
                <p className="mt-2 body-6 text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
