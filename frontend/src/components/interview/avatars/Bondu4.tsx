"use client";

/**
 * "Bondu 4", Nova's avatar: a dark glass disc held by a slowly turning ring of light,
 * with a silk voice wave across its middle. Calm and minimal, like a premium assistant.
 *
 *   idle       the ring turns slowly, the wave is a thin breathing line
 *   speaking   three silk lines swell and ripple with her real voice
 *   listening  the ring glows brighter and a soft pulse runs along the wave
 *   thinking   a bright comet sweeps around the ring, the wave turns into three pulsing dots
 *
 * Interactive: the ring glows toward the mouse, the glass sheen follows it, and a
 * click sends a flash around the ring. Reduced motion settings show a still frame.
 */

import { useEffect, useRef } from "react";
import { novaLevel } from "@/lib/nova";
import type { NovaMood } from "../NovaAvatar";

const LIME = [184, 243, 107];
const TEAL = [86, 222, 196];
const WHITE = [244, 255, 232];
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

const SPIN = { idle: 0.25, speaking: 0.45, listening: 0.35, thinking: 0.6 } as const;

export default function Bondu4({ mood, size }: { mood: NovaMood; size: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const g = ctx;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    g.scale(dpr, dpr);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const c = size / 2;
    const R = size * 0.36; // the ring
    const disc = R * 0.9; // the glass inside it

    let voice = 0;
    let listen = 0;
    let think = 0;
    let hover = 0;
    let hovering = false;
    let angle = 0;
    let lean = { x: 0, y: 0 };
    let target = { x: 0, y: 0 };
    let flashes: number[] = [];
    let visible = true;
    let raf = 0;
    let last = performance.now();
    const start = last;

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      target = { x: ((e.clientX - r.left) / r.width - 0.5) * 2, y: ((e.clientY - r.top) / r.height - 0.5) * 2 };
    };
    const onEnter = () => (hovering = true);
    const onLeave = () => {
      hovering = false;
      target = { x: 0, y: 0 };
    };
    const onClick = () => flashes.push(performance.now());
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerenter", onEnter);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("click", onClick);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible && !reduce) raf = requestAnimationFrame(frame);
    });
    io.observe(canvas);

    function draw(now: number) {
      const m = moodRef.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;

      const heard = novaLevel();
      const fake = m === "speaking" ? 0.35 + 0.35 * Math.abs(Math.sin(t * 7.5) * Math.sin(t * 3.1)) : 0;
      voice += ((m === "speaking" ? (heard > 0.02 ? heard : fake) : 0) - voice) * 0.22;
      listen += ((m === "listening" ? 1 : 0) - listen) * 0.06;
      think += ((m === "thinking" ? 1 : 0) - think) * 0.06;
      hover += ((hovering ? 1 : 0) - hover) * 0.08;
      lean.x += (target.x - lean.x) * 0.08;
      lean.y += (target.y - lean.y) * 0.08;
      angle += dt * SPIN[m] * Math.PI;

      g.clearRect(0, 0, size, size);

      // Backdrop
      const bg = g.createRadialGradient(c, c, R * 0.4, c, c, c);
      bg.addColorStop(0, "#141813");
      bg.addColorStop(1, "#0d0d0d");
      g.beginPath();
      g.arc(c, c, c - 1, 0, Math.PI * 2);
      g.fillStyle = bg;
      g.fill();
      g.strokeStyle = "rgba(255,255,255,0.06)";
      g.lineWidth = 1;
      g.stroke();

      const glowAmt = 0.35 + voice * 0.45 + listen * 0.25 + hover * 0.2;

      // Soft halo glow behind the ring
      g.save();
      g.filter = `blur(${size * 0.045}px)`;
      g.beginPath();
      g.arc(c, c, R, 0, Math.PI * 2);
      g.strokeStyle = rgba(LIME, 0.35 * glowAmt + 0.1);
      g.lineWidth = size * (0.05 + voice * 0.03);
      g.stroke();
      g.restore();

      // Glow toward the mouse
      if (hover > 0.02) {
        const ma = Math.atan2(lean.y, lean.x);
        const gx = c + Math.cos(ma) * R;
        const gy = c + Math.sin(ma) * R;
        const mg = g.createRadialGradient(gx, gy, 0, gx, gy, size * 0.22);
        mg.addColorStop(0, rgba(WHITE, 0.35 * hover));
        mg.addColorStop(1, rgba(WHITE, 0));
        g.fillStyle = mg;
        g.fillRect(0, 0, size, size);
      }

      // The ring: a turning gradient of light
      const ring = g.createConicGradient(angle, c, c);
      ring.addColorStop(0, rgba(LIME, 1));
      ring.addColorStop(0.25, rgba(TEAL, 0.9));
      ring.addColorStop(0.5, rgba(LIME, 0.25));
      ring.addColorStop(0.75, rgba(WHITE, 0.85));
      ring.addColorStop(1, rgba(LIME, 1));
      g.beginPath();
      g.arc(c, c, R, 0, Math.PI * 2);
      g.strokeStyle = ring;
      g.lineWidth = Math.max(1.5, size * (0.012 + voice * 0.008 + listen * 0.004));
      g.stroke();

      // Thinking: a bright comet sweeping round
      if (think > 0.02) {
        const a0 = t * 4;
        const comet = g.createConicGradient(a0, c, c);
        comet.addColorStop(0, rgba(WHITE, 0));
        comet.addColorStop(0.16, rgba(WHITE, 0.95 * think));
        comet.addColorStop(0.17, rgba(WHITE, 0));
        comet.addColorStop(1, rgba(WHITE, 0));
        g.beginPath();
        g.arc(c, c, R, 0, Math.PI * 2);
        g.strokeStyle = comet;
        g.lineWidth = size * 0.022;
        g.lineCap = "round";
        g.stroke();
      }

      // Click flashes run round the ring
      flashes = flashes.filter((s) => now - s < 800);
      for (const s of flashes) {
        const p = (now - s) / 800;
        g.beginPath();
        g.arc(c, c, R + p * size * 0.06, 0, Math.PI * 2);
        g.strokeStyle = rgba(WHITE, 0.8 * (1 - p));
        g.lineWidth = 2;
        g.stroke();
      }

      // Glass disc
      g.save();
      g.beginPath();
      g.arc(c, c, disc, 0, Math.PI * 2);
      g.clip();
      const glass = g.createRadialGradient(c, c + disc * 0.4, disc * 0.1, c, c, disc);
      glass.addColorStop(0, "#14201a");
      glass.addColorStop(1, "#090b09");
      g.fillStyle = glass;
      g.fillRect(c - disc, c - disc, disc * 2, disc * 2);

      // Inner glow that grows with her voice
      const ig = g.createRadialGradient(c, c, 0, c, c, disc);
      ig.addColorStop(0, rgba(LIME, 0.08 + voice * 0.22 + listen * 0.06));
      ig.addColorStop(1, rgba(LIME, 0));
      g.fillStyle = ig;
      g.fillRect(c - disc, c - disc, disc * 2, disc * 2);

      // Silk voice wave: three soft lines
      const w = disc * 1.5;
      const x0 = c - w / 2;
      const lines = [
        { col: LIME, amp: 1, freq: 2.2, speed: 3.2, ph: 0, width: 2.2, alpha: 1 },
        { col: TEAL, amp: 0.7, freq: 3.1, speed: -2.4, ph: 1.7, width: 1.6, alpha: 0.75 },
        { col: WHITE, amp: 0.45, freq: 4.2, speed: 4.1, ph: 3.1, width: 1.2, alpha: 0.6 },
      ];
      const waveVis = 1 - think;
      if (waveVis > 0.02) {
        g.globalCompositeOperation = "lighter";
        for (const L of lines) {
          const base = disc * (0.03 + listen * 0.05 * (0.6 + 0.4 * Math.sin(t * 3)));
          const amp = (base + voice * disc * 0.42) * L.amp;
          g.beginPath();
          for (let i = 0; i <= 80; i++) {
            const u = i / 80;
            const env = Math.sin(u * Math.PI) ** 2; // taper at both ends
            const y = c + Math.sin(u * Math.PI * 2 * L.freq + t * L.speed + L.ph) * amp * env;
            const x = x0 + u * w;
            if (i === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.strokeStyle = rgba(L.col, L.alpha * waveVis);
          g.lineWidth = Math.max(1, (L.width * size) / 220);
          g.lineCap = "round";
          g.stroke();
        }
        g.globalCompositeOperation = "source-over";
      }

      // Thinking: three dots in place of the wave
      if (think > 0.02) {
        for (let i = 0; i < 3; i++) {
          const p = 0.5 + 0.5 * Math.sin(t * 5 - i * 0.9);
          g.beginPath();
          g.arc(c + (i - 1) * disc * 0.28, c, size * (0.014 + p * 0.008), 0, Math.PI * 2);
          g.fillStyle = rgba(LIME, (0.4 + p * 0.6) * think);
          g.fill();
        }
      }

      // Glass sheen that follows the mouse
      const sx = c - disc * 0.3 + lean.x * disc * 0.25;
      const sy = c - disc * 0.55 + lean.y * disc * 0.15;
      const sheen = g.createRadialGradient(sx, sy, 0, sx, sy, disc * 0.7);
      sheen.addColorStop(0, `rgba(255,255,255,${0.1 + hover * 0.06})`);
      sheen.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = sheen;
      g.beginPath();
      g.ellipse(sx, sy, disc * 0.75, disc * 0.4, -0.3, 0, Math.PI * 2);
      g.fill();
      g.restore();

      // Fine inner rim
      g.beginPath();
      g.arc(c, c, disc, 0, Math.PI * 2);
      g.strokeStyle = "rgba(255,255,255,0.08)";
      g.lineWidth = 1;
      g.stroke();
    }

    function frame(now: number) {
      draw(now);
      if (visible) raf = requestAnimationFrame(frame);
    }

    if (reduce) draw(start);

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
