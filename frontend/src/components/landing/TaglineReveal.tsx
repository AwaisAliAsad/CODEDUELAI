"use client";

import { useEffect, useRef, useState } from "react";

const TAGLINE = "Know exactly why you scored what you scored. Every point maps to a written rubric, not a black box.";

/** Large tagline whose words light up one by one as it scrolls into view. */
export default function TaglineReveal() {
  const words = TAGLINE.split(" ");
  const ref = useRef<HTMLParagraphElement>(null);
  const [lit, setLit] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLit(words.length);
      return;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const trigger = window.innerHeight * 0.75; // words light up as they pass this line
      const progress = (trigger - rect.top) / (rect.height + window.innerHeight * 0.25);
      setLit(Math.max(0, Math.min(words.length, Math.floor(progress * words.length * 1.2))));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [words.length]);

  return (
    <section className="px-4 py-24 sm:py-32" aria-label="Our promise">
      <p ref={ref} className="heading-2 mx-auto max-w-hero">
        {words.map((w, i) => (
          <span key={i} className={`transition duration-500 ease-out ${i < lit ? "text-white" : "text-white/30"}`}>
            {w}{" "}
          </span>
        ))}
      </p>
    </section>
  );
}
