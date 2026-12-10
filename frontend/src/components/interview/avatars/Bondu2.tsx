"use client";

/**
 * "Bondu 2": a glowing core with a cartoon face, inside a turning shell of light particles.
 *
 *   idle       the shell turns slowly, Nova floats, looks around and blinks
 *   speaking   the mouth and the shell move with her real voice (lib/nova.ts novaLevel)
 *   listening  the shell draws in, ripples flow out and her eyes open wider
 *   thinking   the particles swirl fast and her eyes look up, three dots orbit
 *
 * Interactive: her eyes follow the mouse, the shell tilts toward it and particles
 * lean in on hover; a click makes her smile and sends out a burst of sparks.
 * Reduced motion settings show a still frame.
 */

import { useEffect, useRef } from "react";
import { novaLevel } from "@/lib/nova";
import type { NovaMood } from "../NovaAvatar";

const ACCENT = [184, 243, 107]; // #B8F36B
const CYAN = [120, 230, 210];
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

const MOOD = {
  idle: { spin: 0.25, energy: 0.3 },
  speaking: { spin: 0.55, energy: 0.8 },
  listening: { spin: 0.35, energy: 0.5 },
  thinking: { spin: 1.6, energy: 0.6 },
} as const;

/** Points spread evenly over a sphere (Fibonacci lattice). */
function spherePoints(n: number) {
  const pts: { x: number; y: number; z: number; seed: number }[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = golden * i;
    pts.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, seed: Math.random() * Math.PI * 2 });
  }
  return pts;
}

export default function Bondu2({ mood, size }: { mood: NovaMood; size: number }) {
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
    const shellR = size * 0.38;
    const coreR = size * 0.25;
    const points = spherePoints(size > 150 ? 220 : 150);

    // Eased state
    let energy: number = MOOD[moodRef.current].energy;
    let spin = 0;
    let voice = 0;
    let hover = 0;
    let hovering = false;
    let lean = { x: 0, y: 0 };
    let target = { x: 0, y: 0 };
    let look = { x: 0, y: 0 }; // where the eyes look when the mouse is away
    let nextGlance = 0;
    let smileUntil = 0;
    let sparks: { x: number; y: number; vx: number; vy: number; born: number }[] = [];
    let ripples: number[] = [];
    let lastRipple = 0;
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
    const onClick = () => {
      const now = performance.now();
      smileUntil = now + 1400;
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + Math.random() * 0.3;
        const v = size * (0.004 + Math.random() * 0.006);
        sparks.push({ x: c, y: c, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: now });
      }
    };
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

      // Real voice level while speaking, a gentle made-up one if the browser voice gives none
      const heard = novaLevel();
      const fake = m === "speaking" ? 0.35 + 0.35 * Math.abs(Math.sin(t * 9) * Math.sin(t * 4.3)) : 0;
      voice += ((m === "speaking" ? Math.max(heard, heard > 0.02 ? 0 : fake) : 0) - voice) * 0.35;
      energy += (cfg.energy - energy) * 0.05;
      hover += ((hovering ? 1 : 0) - hover) * 0.08;
      lean.x += (target.x - lean.x) * 0.08;
      lean.y += (target.y - lean.y) * 0.08;
      spin += dt * cfg.spin;

      // Eyes wander a little when nobody points at her
      if (!hovering && now > nextGlance) {
        look = m === "thinking" ? { x: 0.5, y: -0.7 } : { x: (Math.random() - 0.5) * 0.8, y: (Math.random() - 0.5) * 0.4 };
        nextGlance = now + 1500 + Math.random() * 2500;
      }
      const gaze = hovering ? lean : look;

      const float = Math.sin(t * 1.2) * size * 0.012;
      const cx = c + lean.x * size * 0.03;
      const cy = c + lean.y * size * 0.03 + float;

      g.clearRect(0, 0, size, size);

      // Backdrop
      const bg = g.createRadialGradient(c, c, size * 0.05, c, c, c);
      bg.addColorStop(0, "#1c2116");
      bg.addColorStop(1, "#121212");
      g.beginPath();
      g.arc(c, c, c - 1, 0, Math.PI * 2);
      g.fillStyle = bg;
      g.fill();
      g.strokeStyle = "#2e2e2e";
      g.lineWidth = 1;
      g.stroke();

      // Listening: soft ripples flowing out
      if (m === "listening" && now - lastRipple > 900) {
        ripples.push(now);
        lastRipple = now;
      }
      ripples = ripples.filter((s) => now - s < 1800);
      for (const s of ripples) {
        const p = (now - s) / 1800;
        g.beginPath();
        g.arc(cx, cy, coreR * (1.1 + p * 1.1), 0, Math.PI * 2);
        g.strokeStyle = rgba(ACCENT, 0.45 * (1 - p));
        g.lineWidth = 1.5;
        g.stroke();
      }

      // Particle shell: rotate, tilt toward the mouse, breathe with energy and voice
      const tiltX = lean.y * 0.5 + 0.35;
      const tiltY = spin + lean.x * 0.6;
      const pull = m === "listening" ? 0.9 : 1;
      const proj = points.map((pt) => {
        const wob = 1 + Math.sin(t * 2 + pt.seed) * 0.04 * energy + voice * 0.18 * Math.sin(pt.seed * 3 + t * 12) ** 2;
        let x = pt.x * wob;
        let y = pt.y * wob;
        let z = pt.z * wob;
        if (m === "thinking") {
          // Swirl: squash toward a ring
          y *= 0.55;
        }
        // rotate around Y then X
        const cosY = Math.cos(tiltY), sinY = Math.sin(tiltY);
        [x, z] = [x * cosY - z * sinY, x * sinY + z * cosY];
        const cosX = Math.cos(tiltX), sinX = Math.sin(tiltX);
        [y, z] = [y * cosX - z * sinX, y * sinX + z * cosX];
        const persp = 1 / (1.8 - z * 0.6);
        const r = shellR * pull * (1 + hover * 0.06);
        return { sx: cx + x * r * persp * 1.25, sy: cy + y * r * persp * 1.25, z };
      });

      const dot = (p: { sx: number; sy: number; z: number }, front: boolean) => {
        const depth = (p.z + 1) / 2; // 0 back, 1 front
        const rad = size * (0.004 + depth * 0.008) * (1 + voice * 0.6);
        g.beginPath();
        g.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
        const col = depth > 0.5 ? ACCENT : CYAN;
        // Keep the face clear: particles in front of the core are faint
        const overFace = front && Math.hypot(p.sx - cx, p.sy - cy) < coreR * 1.02 ? 0.25 : 1;
        g.fillStyle = rgba(col, (front ? 0.25 + depth * 0.55 : 0.12 + depth * 0.35) * overFace);
        g.fill();
      };
      proj.filter((p) => p.z < 0).forEach((p) => dot(p, false));

      // Core glow
      g.save();
      g.filter = `blur(${size * 0.05}px)`;
      g.beginPath();
      g.arc(cx, cy, coreR * (1.15 + voice * 0.2 + energy * 0.1), 0, Math.PI * 2);
      g.fillStyle = rgba(ACCENT, 0.35 + voice * 0.3);
      g.fill();
      g.restore();

      // Core: a glossy lime sphere
      const core = g.createRadialGradient(cx - coreR * 0.35, cy - coreR * 0.4, coreR * 0.1, cx, cy, coreR);
      core.addColorStop(0, "#efffd6");
      core.addColorStop(0.45, "#b8f36b");
      core.addColorStop(1, "#6fae2c");
      g.beginPath();
      g.arc(cx, cy, coreR * (1 + voice * 0.05), 0, Math.PI * 2);
      g.fillStyle = core;
      g.fill();

      // Face
      const fx = cx + gaze.x * coreR * 0.18;
      const fy = cy + gaze.y * coreR * 0.14;
      const happy = now < smileUntil;
      const blinkPhase = (now + 700) % 3800;
      const blink = blinkPhase < 120 ? 0.1 : 1;
      const eyeW = coreR * 0.13 * (1 + hover * 0.15 + (m === "listening" ? 0.12 : 0));
      const eyeH = coreR * 0.24 * (1 + hover * 0.15 + (m === "listening" ? 0.15 : 0)) * blink;
      g.fillStyle = "#0B1400";
      for (const side of [-1, 1]) {
        const ex = fx + side * coreR * 0.32;
        const ey = fy - coreR * 0.12;
        if (happy) {
          // Happy closed eyes: little arches
          g.beginPath();
          g.lineWidth = coreR * 0.09;
          g.lineCap = "round";
          g.strokeStyle = "#0B1400";
          g.arc(ex, ey + eyeH * 0.3, eyeW * 1.2, Math.PI * 1.1, Math.PI * 1.9);
          g.stroke();
        } else {
          g.beginPath();
          g.ellipse(ex, ey, eyeW, Math.max(eyeH, coreR * 0.02), 0, 0, Math.PI * 2);
          g.fill();
          // Sparkle in the eye
          g.beginPath();
          g.arc(ex + eyeW * 0.35, ey - eyeH * 0.4, eyeW * 0.32, 0, Math.PI * 2);
          g.fillStyle = "rgba(255,255,255,0.85)";
          g.fill();
          g.fillStyle = "#0B1400";
        }
      }
      // Cheeks
      g.fillStyle = "rgba(255,140,120,0.25)";
      for (const side of [-1, 1]) {
        g.beginPath();
        g.ellipse(fx + side * coreR * 0.55, fy + coreR * 0.18, coreR * 0.12, coreR * 0.07, 0, 0, Math.PI * 2);
        g.fill();
      }
      // Mouth: opens with her voice, smiles when happy, a small "o" when listening
      const mx = fx;
      const my = fy + coreR * 0.3;
      g.fillStyle = "#0B1400";
      g.strokeStyle = "#0B1400";
      g.lineCap = "round";
      if (m === "speaking" && voice > 0.04) {
        const open = coreR * (0.06 + voice * 0.22);
        g.beginPath();
        g.ellipse(mx, my, coreR * (0.16 + voice * 0.05), open, 0, 0, Math.PI * 2);
        g.fill();
        g.beginPath();
        g.ellipse(mx, my + open * 0.45, coreR * 0.09, open * 0.35, 0, 0, Math.PI * 2);
        g.fillStyle = "#ff8f7a";
        g.fill();
      } else if (m === "listening" && !happy) {
        g.beginPath();
        g.ellipse(mx, my, coreR * 0.06, coreR * 0.07, 0, 0, Math.PI * 2);
        g.fill();
      } else {
        g.beginPath();
        g.lineWidth = coreR * 0.07;
        const w = happy || hover > 0.5 ? 0.26 : 0.18;
        g.arc(mx, my - coreR * 0.12, coreR * w, Math.PI * 0.2, Math.PI * 0.8);
        g.stroke();
      }

      // Front half of the shell, over the core
      proj.filter((p) => p.z >= 0).forEach((p) => dot(p, true));

      // Thinking: three dots orbiting
      if (m === "thinking") {
        for (let i = 0; i < 3; i++) {
          const a = t * 3 - i * 0.5;
          g.beginPath();
          g.arc(cx + Math.cos(a) * coreR * 1.45, cy + Math.sin(a) * coreR * 0.5, size * (0.014 - i * 0.003), 0, Math.PI * 2);
          g.fillStyle = rgba(ACCENT, 1 - i * 0.28);
          g.fill();
        }
      }

      // Click sparks
      sparks = sparks.filter((s) => now - s.born < 900);
      for (const s of sparks) {
        const age = (now - s.born) / 900;
        s.x += s.vx * dt * 60;
        s.y += s.vy * dt * 60;
        g.beginPath();
        g.arc(s.x, s.y, size * 0.008 * (1 - age), 0, Math.PI * 2);
        g.fillStyle = rgba(ACCENT, 1 - age);
        g.fill();
      }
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
