/**
 * A small AI persona portrait for each of Nova's voices: its own colours, hair and look,
 * drawn in SVG (no image files). Unknown voice ids get a look picked from their name.
 */

type Hair = "long" | "bob" | "bun" | "wave" | "short" | "side" | "buzz" | "curly";

interface Look {
  bg: [string, string];
  skin: string;
  hair: Hair;
  hairColor: string;
  top: string; // clothes
  glow: string; // the AI accent: eye light and ring
  glasses?: boolean;
  beard?: boolean;
}

const LOOKS: Record<string, Look> = {
  // Studio voices (Groq Orpheus)
  hannah: { bg: ["#2a1f3d", "#5b3a7a"], skin: "#F1C9A5", hair: "long", hairColor: "#3b2416", top: "#B8F36B", glow: "#B8F36B" },
  diana: { bg: ["#10293a", "#1f5c7a"], skin: "#E0AC83", hair: "bun", hairColor: "#1b1410", top: "#56DEC4", glow: "#56DEC4" },
  autumn: { bg: ["#3a1d12", "#a0522d"], skin: "#F6D7BF", hair: "wave", hairColor: "#b5562b", top: "#F5C451", glow: "#F5C451" },
  austin: { bg: ["#122a1d", "#2f7a4f"], skin: "#E0AC83", hair: "short", hairColor: "#2a1a10", top: "#7FB2FF", glow: "#B8F36B" },
  daniel: { bg: ["#1c1f33", "#3d4a8a"], skin: "#C68B5E", hair: "side", hairColor: "#141010", top: "#E6E6E6", glow: "#7FB2FF", glasses: true },
  troy: { bg: ["#1a1a1a", "#4a4a4a"], skin: "#8D5A3B", hair: "buzz", hairColor: "#0e0b09", top: "#B8F36B", glow: "#B8F36B", beard: true },
  // On-device voices (Kokoro)
  af_heart: { bg: ["#3a1426", "#8a2f5a"], skin: "#F1C9A5", hair: "wave", hairColor: "#5a2a18", top: "#FF8FA3", glow: "#FF8FA3" },
  af_bella: { bg: ["#1d2a12", "#4f7a2f"], skin: "#F6D7BF", hair: "long", hairColor: "#d9a75a", top: "#B8F36B", glow: "#B8F36B" },
  af_nicole: { bg: ["#16233a", "#3a5f8a"], skin: "#E0AC83", hair: "bob", hairColor: "#1b1410", top: "#A7C7FF", glow: "#A7C7FF" },
  bf_emma: { bg: ["#2e2414", "#7a5f2f"], skin: "#F1C9A5", hair: "bun", hairColor: "#8a4b22", top: "#F5C451", glow: "#F5C451", glasses: true },
  am_michael: { bg: ["#12263a", "#2f5f7a"], skin: "#F1C9A5", hair: "side", hairColor: "#4a2c18", top: "#56DEC4", glow: "#56DEC4" },
  am_adam: { bg: ["#24163a", "#4f2f7a"], skin: "#C68B5E", hair: "curly", hairColor: "#140e0a", top: "#C9A7FF", glow: "#C9A7FF", beard: true },
  bm_george: { bg: ["#1f2420", "#4a5a4c"], skin: "#E0AC83", hair: "short", hairColor: "#6b6b6b", top: "#E6E6E6", glow: "#B8F36B", glasses: true, beard: true },
};

const POOL = Object.values(LOOKS);

function lookFor(id: string): Look {
  if (LOOKS[id]) return LOOKS[id];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return POOL[h % POOL.length];
}

/** Hair drawn behind the head (long styles). */
function HairBack({ hair, color }: { hair: Hair; color: string }) {
  if (hair === "long") return <path d="M24 34 C24 16 56 16 56 34 L58 62 C50 66 30 66 22 62 Z" fill={color} />;
  if (hair === "wave")
    return (
      <path
        d="M23 34 C23 15 57 15 57 34 C60 40 56 44 59 50 C61 56 56 60 58 64 C48 68 32 68 22 64 C24 60 19 56 21 50 C24 44 20 40 23 34 Z"
        fill={color}
      />
    );
  if (hair === "bob") return <path d="M24 36 C23 17 57 17 56 36 L57 49 C50 52 30 52 23 49 Z" fill={color} />;
  if (hair === "curly")
    return (
      <g fill={color}>
        {[[28, 24], [34, 19], [41, 17], [48, 19], [53, 24], [26, 31], [55, 31]].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="6" />
        ))}
      </g>
    );
  return null;
}

/** Hair drawn over the head (fringe, cap or bun). */
function HairFront({ hair, color }: { hair: Hair; color: string }) {
  switch (hair) {
    case "long":
    case "wave":
    case "bob":
      return <path d="M26 33 C27 20 41 17 54 30 C47 26 37 26 26 33 Z" fill={color} />;
    case "bun":
      return (
        <g fill={color}>
          <circle cx="40" cy="17" r="6.5" />
          <path d="M26 32 C27 19 53 19 54 32 C47 25 33 25 26 32 Z" />
        </g>
      );
    case "short":
      return <path d="M26 33 C25 19 55 19 54 33 C51 26 30 26 26 33 Z" fill={color} />;
    case "side":
      return <path d="M26 34 C25 19 55 17 54 32 C46 23 36 24 26 34 Z" fill={color} />;
    case "buzz":
      return <path d="M27 30 C29 20 51 20 53 30 C46 25 34 25 27 30 Z" fill={color} opacity="0.9" />;
    case "curly":
      return <path d="M27 30 C30 22 50 22 53 30 C46 26 34 26 27 30 Z" fill={color} />;
  }
}

export default function VoicePortrait({ id, size = 56, active = false }: { id: string; size?: number; active?: boolean }) {
  const L = lookFor(id);
  const g = `vp-${id}`;
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} className="shrink-0 rounded-2xl" aria-hidden="true">
      <defs>
        <linearGradient id={`${g}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={L.bg[0]} />
          <stop offset="1" stopColor={L.bg[1]} />
        </linearGradient>
        <radialGradient id={`${g}-light`} cx="0.3" cy="0.2" r="0.8">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.18" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${g}-clip`}>
          <rect width="80" height="80" rx="18" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${g}-clip)`}>
        <rect width="80" height="80" fill={`url(#${g}-bg)`} />
        {/* Faint circuit lines: the AI touch */}
        <g stroke={L.glow} strokeOpacity="0.22" strokeWidth="1" fill="none">
          <path d="M0 18 H12 L18 24 H26" />
          <path d="M80 22 H68 L62 28 H56" />
          <path d="M0 46 H8 L12 42" />
          <path d="M80 50 H72 L68 46" />
        </g>
        <g fill={L.glow} fillOpacity="0.45">
          <circle cx="26" cy="24" r="1.4" />
          <circle cx="56" cy="28" r="1.4" />
        </g>

        <HairBack hair={L.hair} color={L.hairColor} />
        {/* Shoulders and neck */}
        <path d="M8 82 C12 62 27 56 40 56 C53 56 68 62 72 82 Z" fill={L.top} />
        <path d="M8 82 C12 62 27 56 40 56 C53 56 68 62 72 82 Z" fill="#000" fillOpacity="0.18" />
        <rect x="34.5" y="44" width="11" height="14" rx="4" fill={L.skin} />
        <path d="M34.5 52 C38 55 42 55 45.5 52 V56 H34.5 Z" fill="#000" fillOpacity="0.15" />
        {/* Head */}
        <ellipse cx="40" cy="35" rx="13.5" ry="15.5" fill={L.skin} />
        {L.beard && <path d="M27.5 38 C29 50 51 50 52.5 38 C50 46 30 46 27.5 38 Z" fill={L.hairColor} opacity="0.85" />}
        <HairFront hair={L.hair} color={L.hairColor} />
        {/* Eyes with a soft AI light */}
        <g>
          <ellipse cx="34.5" cy="36" rx="1.7" ry="2.1" fill="#1a1410" />
          <ellipse cx="45.5" cy="36" rx="1.7" ry="2.1" fill="#1a1410" />
          <circle cx="35" cy="35.3" r="0.6" fill={L.glow} />
          <circle cx="46" cy="35.3" r="0.6" fill={L.glow} />
        </g>
        {L.glasses && (
          <g fill="none" stroke="#111" strokeWidth="1.3">
            <rect x="30" y="32.5" width="9" height="7" rx="2.5" />
            <rect x="41" y="32.5" width="9" height="7" rx="2.5" />
            <path d="M39 35.5 H41" />
          </g>
        )}
        <path d="M37 42.5 C38.8 44 41.2 44 43 42.5" fill="none" stroke="#7a3b2e" strokeWidth="1.2" strokeLinecap="round" />
        {/* Ear piece: Nova's link */}
        <circle cx="26.8" cy="37" r="2" fill={L.glow} />
        <circle cx="26.8" cy="37" r="3.6" fill="none" stroke={L.glow} strokeOpacity="0.4" />
        <rect width="80" height="80" fill={`url(#${g}-light)`} />
      </g>
      <rect x="0.75" y="0.75" width="78.5" height="78.5" rx="17.5" fill="none" stroke={active ? L.glow : "#ffffff"} strokeOpacity={active ? 0.9 : 0.1} strokeWidth="1.5" />
    </svg>
  );
}
