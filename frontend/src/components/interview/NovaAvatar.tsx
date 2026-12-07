"use client";

/**
 * Nova's AI icon: a living "orb" drawn on a canvas.
 *
 *   idle       slow breathing, soft liquid shape
 *   speaking   the shape pulses and a voice wave plays in the core
 *   listening  rings ripple outward, as if Nova is taking in your words
 *   thinking   a light orbits the core
 *
 * It is interactive: it leans toward the mouse, wakes up on hover and sends
 * out a ripple when clicked. Tiny sizes (chat bubbles) use a static version,
 * and reduced motion settings show a still frame.
 */

import { useEffect, useRef } from "react";

export type NovaMood = "idle" | "speaking" | "listening" | "thinking";

const ACCENT = [184, 243, 107]; // #B8F36B
const INK = "#0B1400";
const STATIC_BELOW = 48; // px

const MOOD = {
  idle: { energy: 0.35, speed: 0.6 },
  speaking: { energy: 1, speed: 1.6 },
  listening: { energy: 0.55, speed: 0.9 },
  thinking: { energy: 0.45, speed: 1.1 },
} as const;

const rgba = (a: number) => `rgba(${ACCENT[0]},${ACCENT[1]},${ACCENT[2]},${a})`;

export default function NovaAvatar({ mood = "idle", size = 220 }: { mood?: NovaMood; size?: number }) {
  if (size < STATIC_BELOW) return <NovaMark size={size} mood={mood} />;
  return <NovaOrb mood={mood} size={size} />;
}

/** Small static mark for chat bubbles. */
function NovaMark({ size, mood }: { size: number; mood: NovaMood }) {
  return (
    <span
      role="img"
      aria-label="Nova"
      className="relative flex shrink-0 items-center justify-center rounded-full bg-surface-3"
      style={{ width: size, height: size }}
    >
      <span className="rounded-full bg-accent" style={{ width: size * 0.42, height: size * 0.42, boxShadow: `0 0 ${size / 3}px ${rgba(0.6)}` }} />
      {mood === "speaking" && <span className="nova-ring absolute inset-0 rounded-full border border-accent" aria-hidden="true" />}
    </span>
  );
}

function NovaOrb({ mood, size }: { mood: NovaMood; size: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const c = size / 2;
    const R = size * 0.3; // base radius of the orb

    // Smoothed values so mood changes and mouse movement ease in
    let energy = MOOD[moodRef.current].energy;
    let lean = { x: 0, y: 0 };
    let target = { x: 0, y: 0 };
    let hover = 0;
    let hovering = false;
    let ripples: number[] = []; // start times of click ripples
    let visible = true;
    let raf = 0;
    const start = performance.now();

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      target = { x: ((e.clientX - r.left) / r.width - 0.5) * 2, y: ((e.clientY - r.top) / r.height - 0.5) * 2 };
    };
    const onEnter = () => (hovering = true);
    const onLeave = () => {
      hovering = false;
      target = { x: 0, y: 0 };
    };
    const onClick = () => ripples.push(performance.now());
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerenter", onEnter);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("click", onClick);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible && !reduce) raf = requestAnimationFrame(frame); // only animate while on screen
    });
    io.observe(canvas);

    /** A soft, wobbling closed shape around (x, y). */
    function blob(x: number, y: number, radius: number, t: number, wobble: number, seed: number) {
      const steps = 64;
      ctx!.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const n =
          Math.sin(a * 3 + t * 1.3 + seed) * 0.5 +
          Math.sin(a * 5 - t * 1.7 + seed * 2) * 0.3 +
          Math.sin(a * 2 + t * 0.9 + seed * 3) * 0.2;
        const r = radius * (1 + n * wobble);
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (i === 0) ctx!.moveTo(px, py);
        else ctx!.lineTo(px, py);
      }
      ctx!.closePath();
    }

    function draw(now: number) {
      const m = moodRef.current;
      const cfg = MOOD[m];
      const t = ((now - start) / 1000) * cfg.speed;

      energy += (cfg.energy - energy) * 0.06;
      hover += ((hovering ? 1 : 0) - hover) * 0.08;
      lean.x += (target.x - lean.x) * 0.08;
      lean.y += (target.y - lean.y) * 0.08;

      const e = energy + hover * 0.25;
      const ox = c + lean.x * size * 0.04;
      const oy = c + lean.y * size * 0.04;
      const breathe = 1 + Math.sin(t * 1.4) * 0.025 * (1 + e);

      ctx!.clearRect(0, 0, size, size);

      // Base disc
      ctx!.beginPath();
      ctx!.arc(c, c, c - 1, 0, Math.PI * 2);
      ctx!.fillStyle = "#1F1F1F";
      ctx!.fill();
      ctx!.lineWidth = 1;
      ctx!.strokeStyle = "#313131";
      ctx!.stroke();

      // Listening: ripples flowing out from the orb
      if (m === "listening") {
        for (let i = 0; i < 3; i++) {
          const p = ((now / 1600 + i / 3) % 1);
          ctx!.beginPath();
          ctx!.arc(ox, oy, R * (1.05 + p * 0.55), 0, Math.PI * 2);
          ctx!.strokeStyle = rgba(0.5 * (1 - p));
          ctx!.lineWidth = 1.5;
          ctx!.stroke();
        }
      }

      // Click ripples
      ripples = ripples.filter((s) => now - s < 900);
      for (const s of ripples) {
        const p = (now - s) / 900;
        ctx!.beginPath();
        ctx!.arc(ox, oy, R * (1 + p * 0.8), 0, Math.PI * 2);
        ctx!.strokeStyle = rgba(0.8 * (1 - p));
        ctx!.lineWidth = 2;
        ctx!.stroke();
      }

      // Glow layers (outer to inner)
      ctx!.save();
      ctx!.filter = `blur(${size * 0.06}px)`;
      blob(ox, oy, R * 1.15 * breathe, t, 0.08 * e, 1);
      ctx!.fillStyle = rgba(0.22 + 0.15 * e);
      ctx!.fill();
      ctx!.restore();

      blob(ox, oy, R * breathe, t, 0.07 * e, 2);
      ctx!.fillStyle = rgba(0.55);
      ctx!.fill();

      blob(ox + lean.x * 2, oy + lean.y * 2, R * 0.82 * breathe, t * 1.2, 0.06 * e, 3);
      ctx!.fillStyle = rgba(1);
      ctx!.fill();

      // Core
      const coreR = R * 0.42;
      const cx = ox + lean.x * size * 0.02;
      const cy = oy + lean.y * size * 0.02;
      ctx!.beginPath();
      ctx!.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx!.fillStyle = INK;
      ctx!.fill();

      if (m === "speaking") {
        // Voice wave: five bars moving like speech
        const bars = 5;
        const w = coreR * 0.16;
        for (let i = 0; i < bars; i++) {
          const h = coreR * (0.25 + 0.55 * Math.abs(Math.sin(t * 3.2 + i * 1.3) * Math.sin(t * 1.9 + i)));
          const x = cx - coreR * 0.56 + i * coreR * 0.28 - w / 2;
          ctx!.fillStyle = rgba(1);
          ctx!.beginPath();
          ctx!.roundRect(x, cy - h / 2, w, h, w / 2);
          ctx!.fill();
        }
      } else if (m === "thinking") {
        // A light orbiting the core
        for (let i = 0; i < 3; i++) {
          const a = t * 2.4 - i * 0.45;
          ctx!.beginPath();
          ctx!.arc(cx + Math.cos(a) * coreR * 0.55, cy + Math.sin(a) * coreR * 0.55, coreR * (0.14 - i * 0.03), 0, Math.PI * 2);
          ctx!.fillStyle = rgba(1 - i * 0.3);
          ctx!.fill();
        }
      } else {
        // Two calm "eyes" that follow the mouse and blink now and then
        const blink = (now % 4200) < 140 ? 0.15 : 1;
        for (const side of [-1, 1]) {
          ctx!.beginPath();
          ctx!.ellipse(
            cx + side * coreR * 0.32 + lean.x * coreR * 0.15,
            cy + lean.y * coreR * 0.15,
            coreR * 0.1,
            coreR * 0.18 * blink,
            0,
            0,
            Math.PI * 2
          );
          ctx!.fillStyle = rgba(1);
          ctx!.fill();
        }
      }
    }

    function frame(now: number) {
      draw(now);
      if (visible) raf = requestAnimationFrame(frame);
    }

    if (reduce) draw(start); // the observer starts the animation otherwise

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerenter", onEnter);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
    };
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Nova, AI interviewer, ${mood}`}
      className="shrink-0 cursor-pointer rounded-full"
      style={{ width: size, height: size }}
    />
  );
}
