// Action shots (SVG) for the side columns of the home page: a home-run swing, a strike into the top corner, a
// tennis smash and a swish. Each sits on a round night-game badge, with motion arcs, speed lines and an impact burst so it reads
// as a moment, not a still life. Just for the look; ids are prefixed so several share a page.

import { Baseball, Basketball } from "./Balls";
import { BaseballBat, SoccerBall, TennisBall, TennisRacket } from "./Gear";

interface ActionProps {
  id: string;
  size?: number;
}

/** The round badge each shot sits on: a deep night-sky disc with a stadium-light glow. */
function Badge({ id, from, to }: { id: string; from: string; to: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${id}-sky`} cx="35%" cy="25%" r="85%">
          <stop offset="0%" stopColor={from} />
          <stop offset="100%" stopColor={to} />
        </radialGradient>
        <clipPath id={`${id}-disc`}>
          <circle cx="100" cy="100" r="94" />
        </clipPath>
      </defs>
      <circle cx="100" cy="100" r="96" fill="#fff" />
      <circle cx="100" cy="100" r="94" fill={`url(#${id}-sky)`} />
      <g clipPath={`url(#${id}-disc)`}>
        <path d="M58 40 L200 96 L200 140 Z" fill="#fff" opacity=".07" />
        <path d="M58 40 L120 200 L170 200 Z" fill="#fff" opacity=".05" />
        {Array.from({ length: 26 }, (_, i) => (
          <circle key={i} cx={4 + i * 8} cy={126 + (i % 3) * 3} r={4.5} fill="#000" opacity=".18" />
        ))}
      </g>
      <circle cx="58" cy="40" r="26" fill="#fff" opacity=".1" />
      <circle cx="58" cy="40" r="12" fill="#fff" opacity=".14" />
      <circle cx="58" cy="40" r="5" fill="#fff" opacity=".6" />
    </>
  );
}

/** A starburst where the ball is struck. */
function Impact({ x, y, r = 16, color = "#ffd84a" }: { x: number; y: number; r?: number; color?: string }) {
  const points = Array.from({ length: 16 }, (_, i) => {
    const angle = (i * Math.PI) / 8;
    const reach = i % 2 ? r * 0.45 : r;
    return `${(x + reach * Math.cos(angle)).toFixed(1)},${(y + reach * Math.sin(angle)).toFixed(1)}`;
  });
  return <polygon points={points.join(" ")} fill={color} opacity=".95" />;
}

/** Straight speed lines trailing behind something moving toward (dx, dy). */
function SpeedLines(props: { x: number; y: number; dx: number; dy: number; color?: string }) {
  const { x, y, dx, dy, color = "#fff" } = props;
  const length = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / length, dy / length];
  const [nx, ny] = [-uy, ux];
  return (
    <g stroke={color} strokeLinecap="round">
      {[-9, 0, 9].map((offset, i) => {
        const sx = x + nx * offset - ux * (12 + i * 4);
        const sy = y + ny * offset - uy * (12 + i * 4);
        const run = 26 - Math.abs(offset);
        return (
          <line
            key={offset}
            x1={sx}
            y1={sy}
            x2={sx - ux * run}
            y2={sy - uy * run}
            strokeWidth={offset === 0 ? 3 : 2}
            opacity={offset === 0 ? 0.9 : 0.6}
          />
        );
      })}
    </g>
  );
}

/** Home run: the bat mid-swing with its sweep behind it, the ball jumping off the barrel toward the seats. */
export function HomeRunSwing({ id, size = 190 }: ActionProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <Badge id={id} from="#1f4fd1" to="#0a1f44" />
      <g clipPath={`url(#${id}-disc)`}>
        <path d="M0 168 Q100 146 200 168 L200 200 L0 200 Z" fill="#c2773d" />
        <path d="M0 176 Q100 156 200 176" stroke="#fff" strokeWidth="2" opacity=".7" fill="none" />
        <path d="M24 112 A70 70 0 0 1 96 50" fill="none" stroke="#fff" strokeWidth="12" opacity=".12" />
        <path d="M34 120 A62 62 0 0 1 102 62" fill="none" stroke="#fff" strokeWidth="6" opacity=".22" />
        <path d="M150 52 Q170 34 192 26" fill="none" stroke="#ffd84a" strokeWidth="2" strokeDasharray="3 5" />
      </g>
      <g transform="translate(58 158) rotate(41) translate(-12 -140)">
        <BaseballBat id={`${id}-bat`} size={150} />
      </g>
      <Impact x={122} y={78} r={18} />
      <SpeedLines x={150} y={52} dx={1} dy={-0.8} />
      <g transform="translate(136 36)">
        <Baseball id={`${id}-ball`} size={30} />
      </g>
    </svg>
  );
}

/** Upper ninety: the ball curling into the top corner, the net bulging behind it. */
export function TopCornerStrike({ id, size = 190 }: ActionProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <Badge id={id} from="#1f9d55" to="#0b3d22" />
      <defs>
        <pattern id={`${id}-mesh`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0 H8 M0 0 V8" stroke="#fff" strokeOpacity=".45" strokeWidth="1" />
        </pattern>
      </defs>
      <g clipPath={`url(#${id}-disc)`}>
        <path d="M0 150 L200 150 L200 200 L0 200 Z" fill="#2f9e57" />
        {[0, 40, 80, 120, 160].map((x) => (
          <rect key={x} x={x} y="150" width="20" height="50" fill="#3bb066" />
        ))}
        <path d="M20 150 L180 150" stroke="#fff" strokeWidth="2" opacity=".8" />
        <path d="M38 66 L162 66 L170 150 L30 150 Z" fill={`url(#${id}-mesh)`} />
        <path d="M128 70 Q150 60 158 78" fill="none" stroke="#fff" strokeWidth="1.5" opacity=".6" />
        <path d="M30 150 L38 66 L162 66 L170 150" fill="none" stroke="#fff" strokeWidth="6" strokeLinejoin="round" />
        <path d="M26 182 Q60 60 134 84" fill="none" stroke="#ffd84a" strokeWidth="2.5" strokeDasharray="4 6" />
      </g>
      <SpeedLines x={136} y={86} dx={1} dy={-0.3} />
      <g transform="translate(124 70)">
        <SoccerBall id={`${id}-ball`} size={34} />
      </g>
    </svg>
  );
}

/** Overhead smash: the racket coming through, the ball flattening off the strings. */
export function TennisSmash({ id, size = 190 }: ActionProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <Badge id={id} from="#3a7bd5" to="#123a74" />
      <g clipPath={`url(#${id}-disc)`}>
        <path d="M0 160 L200 160 L200 200 L0 200 Z" fill="#2c5ea8" />
        <path d="M0 160 H200 M100 160 V200" stroke="#fff" strokeWidth="2.5" opacity=".9" />
        <path d="M0 150 H200" stroke="#f4f6fa" strokeWidth="4" opacity=".55" />
        <path d="M168 110 A74 74 0 0 0 120 34" fill="none" stroke="#fff" strokeWidth="12" opacity=".12" />
        <path d="M156 116 A62 62 0 0 0 116 48" fill="none" stroke="#fff" strokeWidth="6" opacity=".22" />
      </g>
      <g transform="translate(154 166) rotate(-37) translate(-28 -136)">
        <TennisRacket id={`${id}-racket`} size={140} />
      </g>
      <Impact x={70} y={92} r={17} color="#d9f24a" />
      <SpeedLines x={50} y={122} dx={-0.6} dy={1} />
      <g transform="translate(36 108)">
        <TennisBall id={`${id}-ball`} size={28} />
      </g>
    </svg>
  );
}

/** Swish: the ball dropping through the rim, the net snapping, the arc of the shot behind it. */
export function HoopSwish({ id, size = 190 }: ActionProps) {
  const strands = [0, 1, 2, 3, 4, 5];
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true">
      <Badge id={id} from="#f0782b" to="#7a2a06" />
      <g clipPath={`url(#${id}-disc)`}>
        <path d="M0 170 L200 170 L200 200 L0 200 Z" fill="#c98a4b" />
        {[10, 50, 90, 130, 170].map((x) => (
          <line key={x} x1={x} y1="170" x2={x + 14} y2="200" stroke="#a86d34" strokeWidth="2" />
        ))}
        <rect x="56" y="24" width="96" height="64" rx="4" fill="#f6f7fb" stroke="#c3cad6" strokeWidth="2" />
        <rect x="86" y="48" width="36" height="26" fill="none" stroke="#e2641c" strokeWidth="3" />
        <path d="M14 120 Q40 10 96 66" fill="none" stroke="#ffd84a" strokeWidth="2.5" strokeDasharray="4 6" />
      </g>
      <g transform="translate(82 66)">
        <Basketball id={`${id}-ball`} size={42} />
      </g>
      <g stroke="#fff" strokeWidth="1.6" fill="none">
        {strands.map((i) => (
          <path key={i} d={`M${80 + i * 9} 100 L${90 + i * 6} 140`} />
        ))}
        <path d="M84 116 Q104 124 124 116" />
        <path d="M88 130 Q104 136 120 130" />
      </g>
      <path d="M78 100 A26 6 0 0 0 130 100" fill="none" stroke="#e2641c" strokeWidth="4" strokeLinecap="round" />
      <g stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".8">
        <line x1="70" y1="112" x2="60" y2="118" />
        <line x1="138" y1="112" x2="148" y2="118" />
        <line x1="72" y1="128" x2="64" y2="136" />
        <line x1="136" y1="128" x2="144" y2="136" />
      </g>
    </svg>
  );
}
