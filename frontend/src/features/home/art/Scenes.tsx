// Sports scenes (SVG) that fill the empty spots on the home page: a basketball dropping through the hoop, a soccer
// ball in the net, a puck in the hockey goal, a golf ball by the cup, a trophy, and a wide night-game banner with a
// field goal sailing through the uprights. Just for the look; ids are prefixed so several share a page.

import { Basketball, Football } from "./Balls";
import { HockeyPuck, SoccerBall } from "./Gear";

interface SceneProps {
  id: string;
  width?: number;
}

/** Swish: backboard, rim, net, and the ball dropping in, with its arc. */
export function HoopShot({ id, width = 190 }: SceneProps) {
  const net = [74, 84, 94, 104, 114, 124];
  return (
    <svg width={width} height={(width * 230) / 200} viewBox="0 0 200 230" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-pole`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#5b6478" />
          <stop offset="50%" stopColor="#c3cad6" />
          <stop offset="100%" stopColor="#5b6478" />
        </linearGradient>
        <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#dfe4ec" />
        </linearGradient>
      </defs>
      <rect x="150" y="60" width="10" height="170" fill={`url(#${id}-pole)`} />
      <rect x="120" y="66" width="40" height="8" fill="#5b6478" />
      <rect x="40" y="10" width="120" height="78" rx="4" fill={`url(#${id}-glass)`} stroke="#9aa5ba" strokeWidth="2" />
      <rect x="78" y="40" width="44" height="34" fill="none" stroke="#e2641c" strokeWidth="3" />
      <path
        d="M10 40 Q40 -10 92 62"
        fill="none"
        stroke="#e2641c"
        strokeWidth="2"
        strokeDasharray="4 6"
        opacity=".55"
      />
      <ellipse cx="99" cy="98" rx="30" ry="7" fill="none" stroke="#b33a0b" strokeWidth="3" />
      <g transform="translate(75 48)">
        <Basketball id={`${id}-ball`} size={48} />
      </g>
      <g stroke="#f4f6fa" strokeWidth="1.6" fill="none" opacity=".95">
        {net.map((x, i) => (
          <path key={x} d={`M${x - 2} 100 L${82 + i * 7} 142`} />
        ))}
        {net.map((x, i) => (
          <path key={`r${x}`} d={`M${x + 8} 100 L${78 + i * 7} 142`} />
        ))}
        <path d="M78 118 Q99 126 120 118" />
        <path d="M80 132 Q99 138 118 132" />
      </g>
      <path d="M69 98 A30 7 0 0 0 129 98" fill="none" stroke="#e2641c" strokeWidth="4" strokeLinecap="round" />
      <rect x="126" y="95" width="10" height="5" fill="#b33a0b" />
    </svg>
  );
}

/** Goal: the ball bulging the back of the net. */
export function SoccerGoal({ id, width = 190 }: SceneProps) {
  return (
    <svg width={width} height={(width * 150) / 200} viewBox="0 0 200 150" aria-hidden="true">
      <defs>
        <pattern id={`${id}-mesh`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0 H9 M0 0 V9" stroke="#c3cad6" strokeWidth="1" />
        </pattern>
        <linearGradient id={`${id}-grass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3aa35b" />
          <stop offset="100%" stopColor="#1f7a3e" />
        </linearGradient>
      </defs>
      <path d="M0 118 L200 118 L200 150 L0 150 Z" fill={`url(#${id}-grass)`} />
      <path d="M0 132 H200" stroke="#fff" strokeOpacity=".5" strokeWidth="2" />
      <path d="M26 30 L174 30 L190 118 L10 118 Z" fill="#f6f7fb" />
      <path d="M26 30 L174 30 L190 118 L10 118 Z" fill={`url(#${id}-mesh)`} />
      <path d="M40 40 L160 40 L172 112 L28 112 Z" fill="none" stroke="#c3cad6" strokeWidth="1.5" />
      <path d="M10 118 L26 30 L174 30 L190 118" fill="none" stroke="#fff" strokeWidth="6" strokeLinejoin="round" />
      <path d="M10 118 L26 30 L174 30 L190 118" fill="none" stroke="#9aa5ba" strokeWidth="1" />
      <g transform="translate(118 64)">
        <SoccerBall id={`${id}-ball`} size={50} />
      </g>
    </svg>
  );
}

/** Hockey goal: red pipes, white mesh, the puck in the back. */
export function HockeyGoal({ id, width = 190 }: SceneProps) {
  return (
    <svg width={width} height={(width * 150) / 200} viewBox="0 0 200 150" aria-hidden="true">
      <defs>
        <pattern id={`${id}-mesh`} width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M0 0 H8 M0 0 V8" stroke="#c3cad6" strokeWidth="1" />
        </pattern>
        <linearGradient id={`${id}-ice`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f4f9ff" />
          <stop offset="100%" stopColor="#d5e6f7" />
        </linearGradient>
      </defs>
      <rect x="0" y="96" width="200" height="54" fill={`url(#${id}-ice)`} />
      <path d="M40 130 A60 24 0 0 0 160 130" fill="#8fc3ff" opacity=".45" stroke="#c8102e" strokeWidth="2" />
      <rect x="0" y="128" width="200" height="3" fill="#c8102e" opacity=".8" />
      <path d="M44 40 Q100 20 156 40 L162 118 L38 118 Z" fill="#f6f7fb" />
      <path d="M44 40 Q100 20 156 40 L162 118 L38 118 Z" fill={`url(#${id}-mesh)`} />
      <path
        d="M38 118 L44 40 Q100 22 156 40 L162 118"
        fill="none"
        stroke="#c8102e"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path d="M38 118 H162" stroke="#c8102e" strokeWidth="4" />
      <g transform="translate(110 90)">
        <HockeyPuck id={`${id}-puck`} size={40} />
      </g>
    </svg>
  );
}

/** Golf: the green, the flag, the ball an inch from the cup. */
export function GolfGreen({ id, width = 190 }: SceneProps) {
  return (
    <svg width={width} height={(width * 170) / 200} viewBox="0 0 200 170" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-green`} cx="50%" cy="40%" r="60%">
          <stop offset="0%" stopColor="#5cc77a" />
          <stop offset="100%" stopColor="#1f7a3e" />
        </radialGradient>
        <radialGradient id={`${id}-ball`} cx="38%" cy="32%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#c9ced8" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="136" rx="96" ry="30" fill={`url(#${id}-green)`} />
      <ellipse cx="100" cy="136" rx="96" ry="30" fill="none" stroke="#17602f" strokeWidth="2" />
      <ellipse cx="110" cy="134" rx="9" ry="3.5" fill="#0b2e16" />
      <rect x="108.5" y="20" width="3" height="114" fill="#f4f6fa" />
      <path d="M111.5 20 L160 34 L111.5 48 Z" fill="#c8102e" />
      <path d="M111.5 20 L160 34 L111.5 48 Z" fill="#fff" opacity=".12" />
      <circle cx="84" cy="138" r="7" fill={`url(#${id}-ball)`} />
      <path
        d="M50 150 Q66 144 78 140"
        fill="none"
        stroke="#fff"
        strokeOpacity=".5"
        strokeWidth="1.5"
        strokeDasharray="3 4"
      />
    </svg>
  );
}

/** The championship trophy. */
export function Trophy({ id, width = 120 }: SceneProps) {
  return (
    <svg width={width} height={(width * 170) / 140} viewBox="0 0 140 170" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8a6400" />
          <stop offset="30%" stopColor="#f6d365" />
          <stop offset="55%" stopColor="#fff2b0" />
          <stop offset="80%" stopColor="#d4a72c" />
          <stop offset="100%" stopColor="#7a5a00" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="164" rx="44" ry="5" fill="rgba(10,31,68,.18)" />
      <path d="M30 20 Q8 22 10 46 Q14 70 42 72" fill="none" stroke={`url(#${id}-gold)`} strokeWidth="8" />
      <path d="M110 20 Q132 22 130 46 Q126 70 98 72" fill="none" stroke={`url(#${id}-gold)`} strokeWidth="8" />
      <path d="M28 12 H112 Q112 84 70 96 Q28 84 28 12 Z" fill={`url(#${id}-gold)`} />
      <rect x="62" y="94" width="16" height="26" fill={`url(#${id}-gold)`} />
      <path d="M44 120 H96 L100 136 H40 Z" fill={`url(#${id}-gold)`} />
      <rect x="32" y="136" width="76" height="24" rx="3" fill="#1b1f2a" />
      <rect x="44" y="142" width="52" height="12" rx="2" fill={`url(#${id}-gold)`} />
      <path
        d="M70 30 L75 44 L90 44 L78 53 L83 67 L70 58 L57 67 L62 53 L50 44 L65 44 Z"
        fill="#fff"
        opacity=".85"
      />
      <path d="M36 16 Q40 60 60 82" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="4" />
    </svg>
  );
}

/** Night game: stadium lights, the crowd, yard lines, and a field goal splitting the uprights. */
export function FieldGoalBanner({ id }: { id: string }) {
  const crowd = Array.from({ length: 70 }, (_, i) => i);
  return (
    <svg width="100%" viewBox="0 0 800 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#050b1f" />
          <stop offset="100%" stopColor="#1a2b5c" />
        </linearGradient>
        <linearGradient id={`${id}-turf`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2f8f4e" />
          <stop offset="100%" stopColor="#13582a" />
        </linearGradient>
        <radialGradient id={`${id}-light`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fffbe0" stopOpacity=".95" />
          <stop offset="100%" stopColor="#fffbe0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-post`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#c99a00" />
          <stop offset="50%" stopColor="#ffe066" />
          <stop offset="100%" stopColor="#c99a00" />
        </linearGradient>
      </defs>
      <rect width="800" height="240" fill={`url(#${id}-sky)`} />
      {[
        [90, 40],
        [710, 40],
      ].map(([x, y]) => (
        <g key={x}>
          <circle cx={x} cy={y} r="70" fill={`url(#${id}-light)`} />
          <rect x={x - 3} y={y} width="6" height="100" fill="#3a4257" />
          <rect x={x - 26} y={y - 12} width="52" height="20" rx="3" fill="#fffbe0" />
          <g fill="#f6f1c8">
            {[0, 1, 2, 3].map((n) => (
              <circle key={n} cx={x - 18 + n * 12} cy={y - 2} r="4" />
            ))}
          </g>
        </g>
      ))}
      <rect y="120" width="800" height="34" fill="#0d1733" />
      <g>
        {crowd.map((n) => (
          <circle
            key={n}
            cx={8 + n * 11.5}
            cy={130 + (n % 3) * 7}
            r="4"
            fill={["#c8102e", "#f4f6fa", "#1f4fd1", "#ffd43b"][n % 4]}
            opacity=".55"
          />
        ))}
      </g>
      <path d="M0 154 H800 V240 H0 Z" fill={`url(#${id}-turf)`} />
      <g stroke="#fff" strokeOpacity=".55" strokeWidth="2">
        {[-3, -2, -1, 0, 1, 2, 3].map((n) => (
          <line key={n} x1={400 + n * 120} y1="154" x2={400 + n * 220} y2="240" />
        ))}
        <line x1="0" y1="200" x2="800" y2="200" strokeOpacity=".3" />
      </g>
      <g fill={`url(#${id}-post)`}>
        <rect x="596" y="96" width="8" height="90" />
        <rect x="556" y="96" width="88" height="7" rx="2" />
        <rect x="556" y="20" width="6" height="80" />
        <rect x="638" y="20" width="6" height="80" />
      </g>
      <path
        d="M150 226 Q380 -40 590 58"
        fill="none"
        stroke="#fff"
        strokeOpacity=".55"
        strokeWidth="2.5"
        strokeDasharray="6 8"
      />
      <g transform="translate(560 34) rotate(25)">
        <Football id={`${id}-ball`} size={58} />
      </g>
      <text
        x="40"
        y="214"
        fontFamily="Bebas Neue, Impact, sans-serif"
        fontSize="40"
        letterSpacing="4"
        fill="#fff"
        opacity=".9"
      >
        IT'S GOOD!
      </text>
    </svg>
  );
}
