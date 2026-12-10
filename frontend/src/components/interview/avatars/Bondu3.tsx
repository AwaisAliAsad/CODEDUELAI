"use client";

/**
 * "Bondu 3": a glass orb with colour flowing inside, ringed by a voice waveform.
 *
 *   idle       colours drift slowly, the ring breathes
 *   speaking   the colours swell and the waveform ring moves with her real voice
 *   listening  rings flow inward into the orb, as if she is taking in your words
 *   thinking   a bright arc sweeps around the orb
 *
 * Interactive: the glass highlight and the colours follow the mouse, the orb brightens
 * on hover, and a click sends out a ripple. Reduced motion settings show a still frame.
 */

import { useEffect, useRef } from "react";
import { novaLevel } from "@/lib/nova";
import type { NovaMood } from "../NovaAvatar";

const LIME = [184, 243, 107];
const TEAL = [64, 214, 190];
const MINT = [226, 255, 200];
const DEEP = [22, 92, 70];
const VIOLET = [120, 140, 255];
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

const MOOD = {
  idle: { energy: 0.25, flow: 0.35 },
  speaking: { energy: 0.75, flow: 0.9 },
  listening: { energy: 0.45, flow: 0.5 },
  thinking: { energy: 0.5, flow: 1.3 },
} as const;

const BARS = 72;

export default function Bondu3({ mood, size }: { mood: NovaMood; size: number }) {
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
    const R = size * 0.3; // the orb
    const ringR = size * 0.39; // the waveform ring

    let energy: number = MOOD[moodRef.current].energy;
    let voice = 0;
    let hover = 0;
    let hovering = false;
    let flowT = 0;
    let lean = { x: 0, y: 0 };
    let target = { x: 0, y: 0 };
    let ripples: number[] = [];
    let lastIn = 0;
    let inflow: number[] = [];
    const bars = new Float32Array(BARS); // eased bar heights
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
    const onClick = () => ripples.push(performance.now());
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
      const cfg = MOOD[m];
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - start) / 1000;

      const heard = novaLevel();
      const fake = m === "speaking" ? 0.3 + 0.3 * Math.abs(Math.sin(t * 8.5) * Math.sin(t * 3.7)) : 0;
      voice += ((m === "speaking" ? (heard > 0.02 ? heard : fake) : 0) - voice) * 0.3;
      energy += (cfg.energy - energy) * 0.05;
      hover += ((hovering ? 1 : 0) - hover) * 0.08;
      lean.x += (target.x - lean.x) * 0.07;
      lean.y += (target.y - lean.y) * 0.07;
      flowT += dt * (cfg.flow + voice * 1.5);

      const cx = c + lean.x * size * 0.015;
      const cy = c + lean.y * size * 0.015;
      const swell = 1 + Math.sin(t * 1.3) * 0.012 + voice * 0.05;

      g.clearRect(0, 0, size, size);

      // Backdrop disc
      const bg = g.createRadialGradient(c, c, R * 0.5, c, c, c);
      bg.addColorStop(0, "#16201a");
      bg.addColorStop(1, "#111111");
      g.beginPath();
      g.arc(c, c, c - 1, 0, Math.PI * 2);
      g.fillStyle = bg;
      g.fill();
      g.strokeStyle = "rgba(255,255,255,0.07)";
      g.lineWidth = 1;
      g.stroke();

      // Ambient glow behind the orb
      const glow = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.6);
      glow.addColorStop(0, rgba(LIME, 0.3 + energy * 0.2 + voice * 0.3 + hover * 0.15));
      glow.addColorStop(1, rgba(LIME, 0));
      g.fillStyle = glow;
      g.beginPath();
      g.arc(cx, cy, R * 1.6, 0, Math.PI * 2);
      g.fill();

      // Waveform ring: thin radial bars, moving with her voice
      for (let i = 0; i < BARS; i++) {
        const a = (i / BARS) * Math.PI * 2 - Math.PI / 2;
        const n = Math.sin(a * 3 + t * 2.2) * 0.5 + Math.sin(a * 7 - t * 3.1) * 0.3 + Math.sin(a * 11 + t * 5) * 0.2;
        const idle = 0.12 + 0.06 * Math.sin(t * 1.5 + i * 0.4);
        const want = m === "speaking" ? idle + voice * (0.55 + 0.45 * n) : m === "listening" ? idle + 0.12 * (0.5 + 0.5 * Math.sin(t * 4 - i * 0.5)) : idle;
        bars[i] += (Math.max(0.05, want) - bars[i]) * 0.25;
        const len = size * 0.085 * bars[i];
        const x1 = cx + Math.cos(a) * (ringR - len / 2);
        const y1 = cy + Math.sin(a) * (ringR - len / 2);
        const x2 = cx + Math.cos(a) * (ringR + len / 2);
        const y2 = cy + Math.sin(a) * (ringR + len / 2);
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.strokeStyle = rgba(i % 2 ? TEAL : LIME, Math.min(1, 0.5 + bars[i] * 0.7));
        g.lineWidth = Math.max(1, size * 0.008);
        g.lineCap = "round";
        g.stroke();
      }

      // Thinking: a bright arc sweeping around
      if (m === "thinking") {
        const a0 = t * 3.2;
        const grad = g.createConicGradient(a0, cx, cy);
        grad.addColorStop(0, rgba(MINT, 0));
        grad.addColorStop(0.18, rgba(LIME, 0.95));
        grad.addColorStop(0.2, rgba(LIME, 0));
        grad.addColorStop(1, rgba(LIME, 0));
        g.beginPath();
        g.arc(cx, cy, R * 1.12, 0, Math.PI * 2);
        g.strokeStyle = grad;
        g.lineWidth = size * 0.012;
        g.stroke();
      }

      // Listening: rings flowing inward
      if (m === "listening" && now - lastIn > 700) {
        inflow.push(now);
        lastIn = now;
      }
      inflow = inflow.filter((s) => now - s < 1400);
      if (m === "listening" || inflow.length) {
        for (const s of inflow) {
          const p = (now - s) / 1400;
          g.beginPath();
          g.arc(cx, cy, R * (1.35 - p * 0.35), 0, Math.PI * 2);
          g.strokeStyle = rgba(TEAL, 0.5 * Math.sin(p * Math.PI));
          g.lineWidth = 1.5;
          g.stroke();
        }
      }

      // Click ripples
      ripples = ripples.filter((s) => now - s < 1000);
      for (const s of ripples) {
        const p = (now - s) / 1000;
        g.beginPath();
        g.arc(cx, cy, R * (1 + p * 0.9), 0, Math.PI * 2);
        g.strokeStyle = rgba(MINT, 0.7 * (1 - p));
        g.lineWidth = 2;
        g.stroke();
      }

      // The orb: colour flowing inside glass
      const r = R * swell;
      g.save();
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.clip();

      const base = g.createRadialGradient(cx, cy + r * 0.3, r * 0.1, cx, cy, r);
      base.addColorStop(0, rgba(DEEP, 1));
      base.addColorStop(1, "#06140e");
      g.fillStyle = base;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);

      g.globalCompositeOperation = "screen";
      g.filter = `blur(${r * 0.12}px)`;
      const blobs: [number[], number, number, number, number][] = [
        // colour, size, speed x, speed y, phase
        [LIME, 0.7, 0.9, 1.1, 0],
        [TEAL, 0.65, 1.3, 0.7, 2],
        [VIOLET, 0.42, 1.1, 0.9, 3],
        [MINT, 0.38, 0.7, 1.5, 4],
        [LIME, 0.5, 1.6, 1.2, 1],
      ];
      for (const [col, s, sx, sy, ph] of blobs) {
        const bx = cx + Math.sin(flowT * sx + ph) * r * 0.45 + lean.x * r * 0.2;
        const by = cy + Math.cos(flowT * sy + ph * 1.3) * r * 0.45 + lean.y * r * 0.2;
        const br = r * s * (0.9 + energy * 0.2 + voice * 0.35);
        const grad = g.createRadialGradient(bx, by, 0, bx, by, br);
        grad.addColorStop(0, rgba(col, 1));
        grad.addColorStop(0.45, rgba(col, 0.75));
        grad.addColorStop(1, rgba(col, 0));
        g.fillStyle = grad;
        g.beginPath();
        g.arc(bx, by, br, 0, Math.PI * 2);
        g.fill();
      }
      g.filter = "none";
      g.globalCompositeOperation = "source-over";

      // Glass: soft shade at the bottom, a highlight that follows the mouse
      const shade = g.createLinearGradient(cx, cy - r, cx, cy + r);
      shade.addColorStop(0, "rgba(255,255,255,0.05)");
      shade.addColorStop(1, "rgba(0,0,0,0.22)");
      g.fillStyle = shade;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);

      const hx = cx - r * 0.35 + lean.x * r * 0.25;
      const hy = cy - r * 0.45 + lean.y * r * 0.2;
      const spec = g.createRadialGradient(hx, hy, 0, hx, hy, r * 0.55);
      spec.addColorStop(0, `rgba(255,255,255,${0.45 + hover * 0.2})`);
      spec.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = spec;
      g.beginPath();
      g.ellipse(hx, hy, r * 0.55, r * 0.38, -0.5, 0, Math.PI * 2);
      g.fill();
      g.restore();

      // Glass rim
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      const rim = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      rim.addColorStop(0, "rgba(255,255,255,0.55)");
      rim.addColorStop(0.5, rgba(LIME, 0.25));
      rim.addColorStop(1, "rgba(255,255,255,0.08)");
      g.strokeStyle = rim;
      g.lineWidth = Math.max(1, size * 0.006);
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
