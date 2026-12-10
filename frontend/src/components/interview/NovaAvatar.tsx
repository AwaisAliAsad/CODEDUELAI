"use client";

/**
 * Nova's AI icon. Which design is used is set in lib/avatarStyle.ts:
 * "bondu4" (avatars/Bondu4.tsx), "bondu3" (avatars/Bondu3.tsx), "bondu2" (avatars/Bondu2.tsx) or "bondu" (avatars/Bondu.tsx, the first design).
 * Below: the first design's notes.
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

import { NOVA_AVATAR } from "@/lib/avatarStyle";
import BonduOrb from "./avatars/Bondu";
import Bondu2 from "./avatars/Bondu2";
import Bondu3 from "./avatars/Bondu3";
import Bondu4 from "./avatars/Bondu4";

export type NovaMood = "idle" | "speaking" | "listening" | "thinking";

const ACCENT = [184, 243, 107]; // #B8F36B
const STATIC_BELOW = 48; // px


const rgba = (a: number) => `rgba(${ACCENT[0]},${ACCENT[1]},${ACCENT[2]},${a})`;

export default function NovaAvatar({ mood = "idle", size = 220 }: { mood?: NovaMood; size?: number }) {
  if (size < STATIC_BELOW) return <NovaMark size={size} mood={mood} />;
  if (NOVA_AVATAR === "bondu") return <BonduOrb mood={mood} size={size} />;
  if (NOVA_AVATAR === "bondu2") return <Bondu2 mood={mood} size={size} />;
  if (NOVA_AVATAR === "bondu3") return <Bondu3 mood={mood} size={size} />;
  return <Bondu4 mood={mood} size={size} />;
}

/** Small static mark for chat bubbles. */
function NovaMark({ size, mood }: { size: number; mood: NovaMood }) {
  const face = NOVA_AVATAR === "bondu2";
  return (
    <span
      role="img"
      aria-label="Nova"
      className="relative flex shrink-0 items-center justify-center rounded-full bg-surface-3"
      style={{ width: size, height: size }}
    >
      <span
        className="relative flex items-center justify-center gap-[12%] rounded-full bg-accent"
        style={{ width: size * (face ? 0.62 : 0.42), height: size * (face ? 0.62 : 0.42), boxShadow: `0 0 ${size / 3}px ${rgba(0.6)}` }}
      >
        {face && (
          <>
            <span className="rounded-full bg-[#0B1400]" style={{ width: size * 0.07, height: size * 0.13 }} />
            <span className="rounded-full bg-[#0B1400]" style={{ width: size * 0.07, height: size * 0.13 }} />
          </>
        )}
      </span>
      {mood === "speaking" && <span className="nova-ring absolute inset-0 rounded-full border border-accent" aria-hidden="true" />}
    </span>
  );
}
