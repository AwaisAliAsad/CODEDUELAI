/**
 * Nova, the AI interviewer character. Pure SVG with CSS animations:
 *   idle      breathing and blinking
 *   speaking  mouth moves, ring pulses
 *   listening head tilts slightly toward the candidate
 *   thinking  eyes look up, thought dots appear
 */

export type NovaMood = "idle" | "speaking" | "listening" | "thinking";

const SKIN = "#E7B48F";
const SKIN_SHADE = "#D49E79";
const HAIR = "#2A1E17";
const SHIRT = "#2F3B24";

export default function NovaAvatar({ mood = "idle", size = 220 }: { mood?: NovaMood; size?: number }) {
  const lookUp = mood === "thinking";
  const tilt = mood === "listening" ? "rotate(-3 100 110)" : "rotate(0 100 110)";
  const eyeY = lookUp ? 88 : 92;
  const eyeShiftX = lookUp ? 3 : 0;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      {mood === "speaking" && (
        <span className="nova-ring absolute inset-0 rounded-full border-2 border-accent" aria-hidden="true" />
      )}
      {mood === "listening" && (
        <span className="absolute inset-0 rounded-full border-2 border-accent/60" aria-hidden="true" />
      )}
      <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label={`Nova is ${mood}`}>
        <circle cx="100" cy="100" r="98" fill="#1F1F1F" />
        <clipPath id="nova-clip">
          <circle cx="100" cy="100" r="98" />
        </clipPath>

        <g clipPath="url(#nova-clip)">
          <g className="nova-head" style={{ transition: "transform 500ms cubic-bezier(0.22,1,0.36,1)" }} transform={tilt}>
            {/* hair behind head */}
            <path d="M54 96 C 50 52, 74 30, 100 30 C 128 30, 152 52, 146 96 L 150 140 C 138 146, 126 140, 124 128 L 76 128 C 74 140, 62 146, 50 140 Z" fill={HAIR} />

            {/* shoulders and shirt */}
            <path d="M24 210 C 28 160, 62 140, 100 140 C 138 140, 172 160, 176 210 Z" fill={SHIRT} />
            <path d="M84 140 L 100 162 L 116 140 Z" fill={SKIN_SHADE} />
            <path d="M80 140 L 100 166 L 120 140" stroke="#B8F36B" strokeWidth="3" fill="none" strokeLinejoin="round" />

            {/* neck */}
            <rect x="88" y="114" width="24" height="30" rx="10" fill={SKIN_SHADE} />

            {/* ears with small earrings */}
            <ellipse cx="63" cy="96" rx="6" ry="9" fill={SKIN_SHADE} />
            <ellipse cx="137" cy="96" rx="6" ry="9" fill={SKIN_SHADE} />
            <circle cx="63" cy="107" r="2.5" fill="#B8F36B" />
            <circle cx="137" cy="107" r="2.5" fill="#B8F36B" />

            {/* face */}
            <ellipse cx="100" cy="90" rx="37" ry="42" fill={SKIN} />

            {/* fringe */}
            <path d="M62 84 C 62 54, 84 42, 104 44 C 126 46, 140 60, 139 84 C 128 68, 112 60, 96 62 C 82 64, 70 72, 62 84 Z" fill={HAIR} />

            {/* eyebrows */}
            <path d={lookUp ? "M78 77 Q 86 71 94 75" : "M78 80 Q 86 75 94 79"} stroke={HAIR} strokeWidth="3" strokeLinecap="round" fill="none" />
            <path d={lookUp ? "M106 75 Q 114 71 122 77" : "M106 79 Q 114 75 122 80"} stroke={HAIR} strokeWidth="3" strokeLinecap="round" fill="none" />

            {/* eyes */}
            <g className="nova-eye">
              <ellipse cx={86 + eyeShiftX} cy={eyeY} rx="4.2" ry="5.2" fill="#161616" />
              <ellipse cx={114 + eyeShiftX} cy={eyeY} rx="4.2" ry="5.2" fill="#161616" />
              <circle cx={87.5 + eyeShiftX} cy={eyeY - 2} r="1.4" fill="#FFFFFF" />
              <circle cx={115.5 + eyeShiftX} cy={eyeY - 2} r="1.4" fill="#FFFFFF" />
            </g>

            {/* cheeks */}
            <circle cx="78" cy="106" r="6" fill="#F09A86" opacity="0.35" />
            <circle cx="122" cy="106" r="6" fill="#F09A86" opacity="0.35" />

            {/* nose */}
            <path d="M100 96 Q 96 106 101 108" stroke="#C48662" strokeWidth="2" strokeLinecap="round" fill="none" />

            {/* mouth */}
            {mood === "speaking" ? (
              <ellipse className="nova-mouth-talk" cx="100" cy="118" rx="7" ry="5" fill="#7A2E2A" />
            ) : (
              <path
                d={mood === "thinking" ? "M93 119 Q 100 117 107 119" : "M90 116 Q 100 124 110 116"}
                stroke="#8F3B33"
                strokeWidth="3"
                strokeLinecap="round"
                fill="none"
              />
            )}
          </g>
        </g>
      </svg>

      {mood === "thinking" && (
        <div className="absolute right-2 top-4 flex gap-1 rounded-full border border-line bg-surface-2 px-2 py-2" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="typing-dot h-1.5 w-1.5 rounded-full bg-white" style={{ animationDelay: `${i * 150}ms` }} />
          ))}
        </div>
      )}
    </div>
  );
}
