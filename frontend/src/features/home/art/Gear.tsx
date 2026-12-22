// Drawn sports gear (SVG) used in the home page's action shots (Action.tsx): soccer ball, tennis ball, baseball bat
// and tennis racket. Shaded so they read as objects. Ids are prefixed so several can sit on one page. The baseball,
// basketball and football are in Balls.tsx.

interface GearProps {
  size?: number;
  id: string;
}

/** Soccer ball: white panels, black pentagons. */
export function SoccerBall({ size = 64, id }: GearProps) {
  const pentagon = (cx: number, cy: number, r: number, turn: number) =>
    Array.from({ length: 5 }, (_, i) => {
      const angle = ((i * 72 + turn - 90) * Math.PI) / 180;
      return `${cx + r * Math.cos(angle)},${cy + r * Math.sin(angle)}`;
    }).join(" ");
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-shade`} cx="38%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#e9ecf1" />
          <stop offset="100%" stopColor="#aab2c0" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx="50" cy="48" r="44" />
        </clipPath>
      </defs>
      <ellipse cx="52" cy="94" rx="30" ry="4" fill="rgba(10,31,68,.18)" />
      <circle cx="50" cy="48" r="44" fill={`url(#${id}-shade)`} />
      <g clipPath={`url(#${id}-clip)`} fill="#1b1f2a" stroke="#1b1f2a" strokeWidth="1.2" strokeLinejoin="round">
        <polygon points={pentagon(50, 48, 14, 0)} />
        {[0, 72, 144, 216, 288].map((turn) => {
          const angle = ((turn - 90) * Math.PI) / 180;
          return (
            <g key={turn}>
              <line
                x1={50 + 14 * Math.cos(angle)}
                y1={48 + 14 * Math.sin(angle)}
                x2={50 + 30 * Math.cos(angle)}
                y2={48 + 30 * Math.sin(angle)}
                fill="none"
              />
              <polygon points={pentagon(50 + 42 * Math.cos(angle), 48 + 42 * Math.sin(angle), 13, turn + 36)} />
            </g>
          );
        })}
      </g>
      <circle cx="50" cy="48" r="44" fill="none" stroke="#7d8799" strokeWidth="1.2" />
      <ellipse cx="35" cy="26" rx="12" ry="7" fill="#fff" opacity=".5" />
    </svg>
  );
}

/** Tennis ball: fuzzy yellow-green, two white seams. */
export function TennisBall({ size = 48, id }: GearProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-felt`} cx="38%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#f4ff8a" />
          <stop offset="65%" stopColor="#cfe32a" />
          <stop offset="100%" stopColor="#8fa10f" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx="50" cy="48" r="44" />
        </clipPath>
      </defs>
      <ellipse cx="52" cy="94" rx="28" ry="4" fill="rgba(10,31,68,.18)" />
      <circle cx="50" cy="48" r="44" fill={`url(#${id}-felt)`} />
      <g clipPath={`url(#${id}-clip)`} fill="none" stroke="#fbfdf0" strokeWidth="4.5" strokeLinecap="round">
        <path d="M14 10 C40 26 40 70 14 88" />
        <path d="M86 10 C60 26 60 70 86 88" />
      </g>
      <ellipse cx="36" cy="26" rx="12" ry="7" fill="#fff" opacity=".35" />
    </svg>
  );
}

/** Baseball bat: ash wood, knob, taped handle. Drawn upright; rotate it with CSS. */
export function BaseballBat({ size = 200, id }: GearProps) {
  return (
    <svg width={size * 0.16} height={size} viewBox="0 0 32 200" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-wood`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#a8723c" />
          <stop offset="35%" stopColor="#e8c38f" />
          <stop offset="60%" stopColor="#d4a467" />
          <stop offset="100%" stopColor="#8a5a2b" />
        </linearGradient>
      </defs>
      <path d="M8 6 Q16 0 24 6 L26 70 Q22 120 19 168 L13 168 Q10 120 6 70 Z" fill={`url(#${id}-wood)`} />
      <rect x="13" y="140" width="6" height="30" fill="#1b1f2a" />
      {[144, 150, 156, 162].map((y) => (
        <line key={y} x1="13" y1={y} x2="19" y2={y + 4} stroke="#4b5263" strokeWidth="1" />
      ))}
      <ellipse cx="16" cy="174" rx="8" ry="5" fill="#7a4f25" />
      <rect x="10" y="20" width="12" height="3" fill="#1b1f2a" opacity=".55" rx="1" />
    </svg>
  );
}

/** Tennis racket: strung oval head, throat, grip. Drawn upright; rotate it with CSS. */
export function TennisRacket({ size = 200, id }: GearProps) {
  const strings = Array.from({ length: 9 }, (_, i) => 16 + i * 6);
  return (
    <svg width={size * 0.4} height={size} viewBox="0 0 80 200" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-frame`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ff5a6e" />
          <stop offset="100%" stopColor="#8f1426" />
        </linearGradient>
        <clipPath id={`${id}-head`}>
          <ellipse cx="40" cy="48" rx="30" ry="40" />
        </clipPath>
      </defs>
      <ellipse cx="40" cy="48" rx="30" ry="40" fill="#f6f7fb" />
      <g clipPath={`url(#${id}-head)`} stroke="#9aa5ba" strokeWidth="1">
        {strings.map((x) => (
          <line key={`v${x}`} x1={x} y1="6" x2={x} y2="90" />
        ))}
        {Array.from({ length: 13 }, (_, i) => 12 + i * 6).map((y) => (
          <line key={`h${y}`} x1="8" y1={y} x2="72" y2={y} />
        ))}
      </g>
      <ellipse cx="40" cy="48" rx="30" ry="40" fill="none" stroke={`url(#${id}-frame)`} strokeWidth="6" />
      <path d="M28 84 L40 112 L52 84" fill="none" stroke={`url(#${id}-frame)`} strokeWidth="6" strokeLinejoin="round" />
      <rect x="36" y="110" width="8" height="40" rx="2" fill={`url(#${id}-frame)`} />
      <rect x="35" y="146" width="10" height="48" rx="3" fill="#1b1f2a" />
      {[150, 158, 166, 174, 182].map((y) => (
        <line key={y} x1="35" y1={y} x2="45" y2={y + 5} stroke="#4b5263" strokeWidth="1.2" />
      ))}
    </svg>
  );
}
