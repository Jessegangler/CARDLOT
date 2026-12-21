// Drawn trading cards, a graded slab and a sealed hobby pack (SVG) for the empty bottom of the home page's side
// columns. Just for the look: no real players, teams, sets or brands; the only name on them is CARDLOT.

import type { ReactElement } from "react";
import { Baseball, Basketball, Football } from "./Balls";

type Sport = "baseball" | "basketball" | "football";

const BALL: Record<Sport, (props: { size: number; id: string }) => ReactElement> = {
  baseball: Baseball,
  basketball: Basketball,
  football: Football,
};

/** The refractor colours behind the ball, per card. */
const FINISH = {
  blue: ["#0b2a6f", "#1f4fd1", "#7fb2ff"],
  red: ["#5e0b18", "#c8102e", "#ff8a95"],
  gold: ["#5a4300", "#b8860b", "#ffe08a"],
  green: ["#06392f", "#0e7c5a", "#7fe3c0"],
} as const;

interface CardProps {
  id: string;
  sport: Sport;
  finish: keyof typeof FINISH;
  /** Corner stamp, e.g. "RC". */
  stamp?: string;
  /** Serial number line, e.g. "07/99". */
  serial?: string;
  /** Bottom plate text, e.g. "ROOKIE". */
  plate: string;
  width?: number;
}

/** A modern chrome-style card: silver border, refractor lines, the ball, a foil stamp and a name plate. */
export function TradingCard({ id, sport, finish, stamp, serial, plate, width = 120 }: CardProps) {
  const [dark, mid, light] = FINISH[finish];
  const Ball = BALL[sport];
  return (
    <svg width={width} height={(width * 350) / 250} viewBox="0 0 250 350" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-frame`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f7f9fc" />
          <stop offset="45%" stopColor="#c3cad6" />
          <stop offset="55%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#9aa5ba" />
        </linearGradient>
        <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor={mid} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="50%" cy="42%" r="45%">
          <stop offset="0%" stopColor={light} stopOpacity=".75" />
          <stop offset="100%" stopColor={light} stopOpacity="0" />
        </radialGradient>
        <pattern
          id={`${id}-refractor`}
          width="10"
          height="10"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(35)"
        >
          <rect width="10" height="10" fill="none" />
          <line x1="0" y1="0" x2="0" y2="10" stroke="#fff" strokeOpacity=".12" strokeWidth="3" />
        </pattern>
        <linearGradient id={`${id}-foil`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff6cc" />
          <stop offset="50%" stopColor="#d4a72c" />
          <stop offset="100%" stopColor="#fff0a8" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="246" height="346" rx="14" fill={`url(#${id}-frame)`} />
      <rect x="14" y="14" width="222" height="322" rx="8" fill={`url(#${id}-face)`} />
      <rect x="14" y="14" width="222" height="322" rx="8" fill={`url(#${id}-refractor)`} />
      <rect x="14" y="14" width="222" height="322" rx="8" fill={`url(#${id}-glow)`} />
      <path d="M14 230 L236 150 L236 336 L14 336 Z" fill="#000" opacity=".18" />
      <g transform="translate(55 70)">
        <Ball size={140} id={`${id}-ball`} />
      </g>
      {stamp ? (
        <g transform="translate(194 30)">
          <path d="M0 0 H32 V30 L16 40 L0 30 Z" fill={`url(#${id}-foil)`} stroke="#7a5a00" strokeWidth="1.5" />
          <text
            x="16"
            y="24"
            textAnchor="middle"
            fontFamily="Bebas Neue, Impact, sans-serif"
            fontSize="20"
            fill="#3d2c00"
          >
            {stamp}
          </text>
        </g>
      ) : null}
      {serial ? (
        <text
          x="30"
          y="50"
          fontFamily="Bebas Neue, Impact, sans-serif"
          fontSize="26"
          letterSpacing="2"
          fill={`url(#${id}-foil)`}
          stroke="#3d2c00"
          strokeWidth=".6"
        >
          {serial}
        </text>
      ) : null}
      <rect x="14" y="276" width="222" height="60" fill="#0a0f1c" opacity=".78" />
      <rect x="14" y="276" width="222" height="3" fill={`url(#${id}-foil)`} />
      <text
        x="125"
        y="318"
        textAnchor="middle"
        fontFamily="Bebas Neue, Impact, sans-serif"
        fontSize="34"
        letterSpacing="3"
        fill="#fff"
      >
        {plate}
      </text>
    </svg>
  );
}

/** A graded card in its hard plastic case: clear shell, label with the grade, the card inside. */
export function GradedSlab({ id, width = 120 }: { id: string; width?: number }) {
  return (
    <svg width={width} height={(width * 430) / 270} viewBox="0 0 270 430" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-shell`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity=".95" />
          <stop offset="50%" stopColor="#dfe4ec" stopOpacity=".9" />
          <stop offset="100%" stopColor="#b9c2d3" stopOpacity=".95" />
        </linearGradient>
        <linearGradient id={`${id}-glare`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff" stopOpacity="0" />
          <stop offset="50%" stopColor="#fff" stopOpacity=".55" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="266" height="426" rx="16" fill={`url(#${id}-shell)`} stroke="#9aa5ba" strokeWidth="2" />
      <rect x="16" y="16" width="238" height="62" rx="6" fill="#fff" stroke="#c3cad6" />
      <rect x="16" y="16" width="238" height="14" rx="6" fill="#c8102e" />
      <text x="28" y="58" fontFamily="Bebas Neue, Impact, sans-serif" fontSize="26" letterSpacing="1" fill="#0a1f44">
        GEM MINT
      </text>
      <text x="234" y="66" textAnchor="end" fontFamily="Bebas Neue, Impact, sans-serif" fontSize="44" fill="#c8102e">
        10
      </text>
      <g fill="#0a1f44">
        {[0, 3, 5, 9, 11, 14, 18, 20, 23, 27, 29, 32].map((x) => (
          <rect key={x} x={120 + x * 2} y="44" width={x % 3 === 0 ? 3 : 1.5} height="22" />
        ))}
      </g>
      <rect x="24" y="92" width="222" height="320" rx="8" fill="#1b2233" opacity=".08" />
      <g transform="translate(35 100)">
        <TradingCard id={`${id}-card`} sport="football" finish="green" stamp="RC" plate="ROOKIE" width={200} />
      </g>
      <rect
        x="2"
        y="2"
        width="266"
        height="426"
        rx="16"
        fill={`url(#${id}-glare)`}
        opacity=".5"
        transform="skewX(-12)"
      />
    </svg>
  );
}

/** A sealed hobby pack: crimped foil, shine, the CARDLOT name. */
export function HobbyPack({ id, width = 100 }: { id: string; width?: number }) {
  const crimp = Array.from({ length: 12 }, (_, i) => `L${10 + i * 15 + 7.5} ${i % 2 ? 8 : 0}`).join(" ");
  return (
    <svg width={width} height={(width * 300) / 200} viewBox="0 0 200 300" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-foil`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0a1f44" />
          <stop offset="45%" stopColor="#1f4fd1" />
          <stop offset="55%" stopColor="#8fb4ff" />
          <stop offset="70%" stopColor="#1f4fd1" />
          <stop offset="100%" stopColor="#c8102e" />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff" stopOpacity="0" />
          <stop offset="50%" stopColor="#fff" stopOpacity=".5" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`M10 14 ${crimp} L190 14 L190 286 L10 286 Z`} fill={`url(#${id}-foil)`} />
      <rect x="10" y="0" width="180" height="22" fill="#000" opacity=".18" />
      <rect x="10" y="276" width="180" height="24" fill="#000" opacity=".22" />
      <path d="M60 20 L100 20 L40 290 L0 290 Z" fill={`url(#${id}-shine)`} opacity=".55" />
      <text
        x="100"
        y="120"
        textAnchor="middle"
        fontFamily="Yellowtail, cursive"
        fontSize="46"
        fill="#fff"
        stroke="#0a1f44"
        strokeWidth="1"
      >
        CardLot
      </text>
      <rect x="40" y="140" width="120" height="30" rx="4" fill="#c8102e" />
      <text
        x="100"
        y="163"
        textAnchor="middle"
        fontFamily="Bebas Neue, Impact, sans-serif"
        fontSize="24"
        letterSpacing="4"
        fill="#fff"
      >
        HOBBY
      </text>
      <g transform="translate(70 186)">
        <Baseball size={60} id={`${id}-ball`} />
      </g>
      <text
        x="100"
        y="268"
        textAnchor="middle"
        fontFamily="Inter, sans-serif"
        fontWeight="800"
        fontSize="12"
        fill="#fff"
      >
        5 CARDS PER PACK
      </text>
    </svg>
  );
}
