// Comic-style sports scenes for the side columns of Home (SideDecor.tsx), in the colours of Detroit's teams: baseball
// in navy and orange, football in Honolulu blue and silver, basketball in royal blue and red. Every scene is the same
// simple recipe: a flat sky, one big disc, the ground, a made-up player (figure.tsx) and the ball. Just for the look.
// To add one, write a scene here and list it in SideDecor.tsx.

import { useId, type CSSProperties, type ReactNode } from "react";
import { Athlete, Shape, type Pose, type Tone, type Uniform } from "./figure";
import { INK, spot } from "./figureShapes";

const LIGHT_SKIN: Tone = ["#f0b98d", "#c98456"];
const TAN_SKIN: Tone = ["#c98a5b", "#99603a"];
const BROWN_SKIN: Tone = ["#96603c", "#693d22"];
const DARK_SKIN: Tone = ["#6f4428", "#4a2a17"];

const WHITE: Tone = ["#ffffff", "#aebccf"];
const BLACK: Tone = ["#2b3448", "#0b1220"];
const NAVY: Tone = ["#17386b", "#0c2340"];
const ORANGE: Tone = ["#fa4616", "#b32a05"];
const HONOLULU: Tone = ["#0a86cc", "#005488"];
const SILVER: Tone = ["#c6ced6", "#838f9c"];
const ROYAL: Tone = ["#2a55d8", "#142f8a"];
const RED: Tone = ["#dc1f3c", "#8d0a22"];

/** Big enough to frame the player. */
const DISC_RADIUS = 78;
/** The area a scene is painted on, well past its square on every side. */
const OUTSIDE = { x: -200, y: -200, width: 600, height: 600 };

/** How far each layer moves either way, in the scene's own units. Minus moves the other way: further back. */
const BACK = -9;
const MIDDLE = -4;
const FRONT = 6;

/** One sheet of a scene. The ground belongs to none and stays put. home.css does the moving. */
function Layer({ depth, children }: { depth: number; children: ReactNode }) {
  return (
    <g className="sports-layer" style={{ "--depth": `${depth}px` } as CSSProperties}>
      {children}
    </g>
  );
}

interface PanelProps {
  sky: string;
  /** The big disc behind the player, and where its centre is. */
  disc: string;
  at: [number, number];
  children: ReactNode;
}

/**
 * What every scene is drawn on: a flat sky, a big disc, and dots in the corner. A scene is laid out in a 200 by 200
 * square, but its picture has no edge: sky, crowd and ground run on past the square (OUTSIDE), so it fills whatever
 * shape it gets.
 */
function Panel({ sky, disc, at: [x, y], children }: PanelProps) {
  const id = useId();
  return (
    <svg className="sports-scene" viewBox="4 4 192 192" aria-hidden="true">
      <defs>
        <pattern id={`${id}-dots`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <circle cx="3.5" cy="3.5" r="1.7" fill={INK} />
        </pattern>
        <linearGradient id={`${id}-fade`} gradientUnits="userSpaceOnUse" x1="200" y1="0" x2="70" y2="140">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <mask id={`${id}-corner`} maskUnits="userSpaceOnUse" {...OUTSIDE}>
          <rect {...OUTSIDE} fill={`url(#${id}-fade)`} />
        </mask>
      </defs>
      <rect {...OUTSIDE} fill={sky} />
      <Layer depth={BACK}>
        <circle cx={x} cy={y} r={DISC_RADIUS} fill={disc} opacity=".78" />
      </Layer>
      <rect {...OUTSIDE} fill={`url(#${id}-dots)`} mask={`url(#${id}-corner)`} opacity=".18" />
      {children}
    </svg>
  );
}

/** Streaks that show which way something is moving. Each one is a start and an end. */
function Streaks({ lines, color = "#fff" }: { lines: [number, number, number, number][]; color?: string }) {
  return (
    <g stroke={color} strokeWidth="3" strokeLinecap="round">
      {lines.map(([x1, y1, x2, y2]) => (
        <line key={`${x1}-${y1}`} x1={x1} y1={y1} x2={x2} y2={y2} />
      ))}
    </g>
  );
}

/** The jagged star where a bat meets a ball. */
function Impact({ x, y, r }: { x: number; y: number; r: number }) {
  const points = Array.from({ length: 20 }, (_, i) => {
    const reach = i % 2 ? r * 0.5 : r;
    const angle = (i * Math.PI) / 10;
    return `${(x + reach * Math.cos(angle)).toFixed(1)},${(y + reach * Math.sin(angle)).toFixed(1)}`;
  }).join(" ");
  return <polygon points={points} fill="#ffe14d" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />;
}

/** The dark, jagged stands behind the field. */
function Crowd({ y }: { y: number }) {
  const peaks = Array.from({ length: 32 }, (_, i) => `L${OUTSIDE.x + i * 20} ${y - ((i * 7) % 5) * 4}`);
  return (
    <Layer depth={MIDDLE}>
      <path d={`M-200 400 ${peaks.join(" ")} V400 Z`} fill={INK} opacity=".38" />
    </Layer>
  );
}

function Ground({ y, color, children }: { y: number; color: string; children?: ReactNode }) {
  return (
    <g>
      <rect x="-200" y={y} width="600" height="400" fill={color} />
      <path d={`M-200 ${y} H400`} stroke={INK} strokeWidth="3" />
      {children}
    </g>
  );
}

function Turf({ y, children }: { y: number; children?: ReactNode }) {
  return (
    <Ground y={y} color="#1d7a4c">
      {children}
    </Ground>
  );
}

function Court({ y }: { y: number }) {
  return (
    <Ground y={y} color="#d9995a">
      <path d={`M20 ${y} l-60 108 M70 ${y} l-36 108 M130 ${y} l36 108 M180 ${y} l60 108`} stroke="#b97a38" />
    </Ground>
  );
}

interface BallProps {
  x: number;
  y: number;
  r?: number;
  turn?: number;
}

function Basketball({ x, y, r = 13, turn = 0 }: BallProps) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${r / 13})`}>
      <Shape paths={[spot([0, 0], 13)]} color="#f5852a" shade="#b9500f">
        <path
          d="M-13 0 H13 M0 -13 V13 M-9 -10 Q-2 0 -9 10 M9 -10 Q2 0 9 10"
          stroke={INK}
          fill="none"
          strokeWidth="1.7"
        />
      </Shape>
    </g>
  );
}

function Baseball({ x, y, r = 7, turn = 0 }: BallProps) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${r / 7})`}>
      <Shape paths={[spot([0, 0], 7)]} color="#fff" shade="#c3cde0">
        <path d="M-5 -6 Q-1 0 -5 6 M5 -6 Q1 0 5 6" stroke="#d7263d" strokeWidth="1.5" fill="none" />
      </Shape>
    </g>
  );
}

function Football({ x, y, r = 14, turn = 0 }: BallProps) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${r / 14})`}>
      <Shape paths={["M-14 0 Q-7 -9 0 -9 Q7 -9 14 0 Q7 9 0 9 Q-7 9 -14 0 Z"]} color="#a5582b" shade="#6d3414">
        <path d="M-8.6 -9 V9 M8.6 -9 V9" stroke="#fff" strokeWidth="2.2" />
        <path d="M-5 -2.6 H5 M-3 -5 V-0.4 M0 -5 V-0.4 M3 -5 V-0.4" stroke="#fff" strokeWidth="1.5" />
      </Shape>
    </g>
  );
}

/** The basket from the side: board, rim and net. `x` and `y` are the middle of the rim. */
function Hoop({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <Shape paths={["M24 -52 L34 -56 L34 14 L24 10 Z"]} color="#fff" shade="#c3cde0" />
      <g stroke={INK} strokeWidth="5" fill="none">
        <path d="M-18 1 L-10 26 M18 1 L10 26 M-9 2 L6 26 M9 2 L-6 26 M-14 14 H14" />
      </g>
      <g stroke="#fff" strokeWidth="2" fill="none">
        <path d="M-18 1 L-10 26 M18 1 L10 26 M-9 2 L6 26 M9 2 L-6 26 M-14 14 H14" />
      </g>
      <path d="M-20 0 H26" stroke={INK} strokeWidth="8" strokeLinecap="round" />
      <path d="M-20 0 H26" stroke="#ff5a1f" strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

const HOME_RUN_POSE: Pose = {
  head: [92, 47],
  tilt: -14,
  facing: "right",
  nearArm: {
    joints: [
      [78, 74],
      [97, 95],
      [120, 88],
    ],
  },
  farArm: {
    joints: [
      [101, 70],
      [116, 78],
      [127, 84],
    ],
  },
  nearLeg: {
    joints: [
      [73, 122],
      [55, 146],
      [40, 172],
    ],
    toes: 20,
  },
  farLeg: {
    joints: [
      [88, 121],
      [113, 142],
      [122, 174],
    ],
  },
};
const HOME_RUN_UNIFORM: Uniform = {
  sport: "baseball",
  skin: TAN_SKIN,
  jersey: WHITE,
  pants: WHITE,
  helmet: NAVY,
  socks: NAVY,
  shoes: BLACK,
  gloves: ORANGE,
  trim: "#fa4616",
};

/** A home-run swing: the ball jumping off the bat toward the seats. */
export function HomeRun() {
  return (
    <Panel sky="#0c2340" disc="#fa4616" at={[128, 84]}>
      <Crowd y={140} />
      <Ground y={164} color="#b8683a" />
      <Layer depth={FRONT}>
        <Impact x={164} y={62} r={25} />
        <Athlete pose={HOME_RUN_POSE} uniform={HOME_RUN_UNIFORM}>
          <g transform="translate(118 90) rotate(-31)">
            <Shape paths={["M-7 -3 H16 Q36 -6 58 -6 Q63 0 58 6 Q36 6 16 3 H-7 Z"]} color="#e9b872" shade="#b57a36" />
          </g>
        </Athlete>
        <Streaks
          lines={[
            [168, 48, 174, 38],
            [159, 44, 164, 32],
            [177, 53, 182, 45],
          ]}
        />
        <Baseball x={180} y={24} r={8.5} turn={30} />
      </Layer>
    </Panel>
  );
}

const DUNK_POSE: Pose = {
  head: [101, 56],
  tilt: -8,
  facing: "right",
  nearArm: {
    joints: [
      [84, 82],
      [62, 98],
      [44, 84],
    ],
  },
  farArm: {
    joints: [
      [105, 78],
      [121, 60],
      [130, 40],
    ],
    fingers: -30,
  },
  nearLeg: {
    joints: [
      [72, 120],
      [97, 143],
      [76, 168],
    ],
    toes: 70,
  },
  farLeg: {
    joints: [
      [82, 116],
      [56, 146],
      [26, 158],
    ],
    toes: 130,
  },
};
const DUNK_UNIFORM: Uniform = {
  sport: "basketball",
  skin: DARK_SKIN,
  jersey: WHITE,
  pants: WHITE,
  helmet: WHITE,
  socks: WHITE,
  shoes: ROYAL,
  trim: "#dc1f3c",
};

/** A one-handed dunk, high above the floor. */
export function Dunk() {
  return (
    <Panel sky="#c8102e" disc="#142f8a" at={[112, 84]}>
      <Crowd y={176} />
      <Streaks
        lines={[
          [14, 128, 40, 112],
          [12, 146, 30, 136],
          [22, 106, 38, 98],
        ]}
      />
      <Hoop x={152} y={66} size={1.1} />
      <Layer depth={FRONT}>
        <Basketball x={144} y={33} r={14} turn={20} />
        <Athlete pose={DUNK_POSE} uniform={DUNK_UNIFORM} />
      </Layer>
    </Panel>
  );
}

const THREE_POSE: Pose = {
  head: [124, 60],
  tilt: 12,
  facing: "left",
  nearArm: {
    joints: [
      [134, 86],
      [110, 72],
      [104, 46],
    ],
    fingers: -140,
  },
  farArm: {
    joints: [
      [114, 86],
      [92, 72],
      [90, 52],
    ],
    fingers: -80,
  },
  nearLeg: {
    joints: [
      [136, 126],
      [120, 146],
      [134, 170],
    ],
    toes: 130,
  },
  farLeg: {
    joints: [
      [126, 126],
      [106, 142],
      [114, 166],
    ],
    toes: 130,
  },
};
const THREE_UNIFORM: Uniform = {
  sport: "basketball",
  skin: LIGHT_SKIN,
  hair: "#6b3a1c",
  jersey: RED,
  pants: RED,
  helmet: RED,
  socks: WHITE,
  shoes: ROYAL,
  trim: "#ffffff",
};

/** A jump shot from behind the three-point line, with the basket far off. */
export function ThreePointer() {
  return (
    <Panel sky="#1d42ba" disc="#f2f5fa" at={[112, 82]}>
      <Crowd y={148} />
      <Court y={164} />
      <path d="M-200 184 Q90 160 104 200 Q108 230 100 300" stroke="#fff" strokeWidth="4" fill="none" />
      <g transform="scale(-1 1)">
        <Hoop x={-42} y={92} size={0.8} />
      </g>
      <path
        d="M42 84 Q48 20 82 22"
        stroke="#fff"
        strokeWidth="3"
        strokeDasharray="2 8"
        strokeLinecap="round"
        fill="none"
      />
      <Layer depth={FRONT}>
        <Basketball x={86} y={27} turn={35} />
        <Athlete pose={THREE_POSE} uniform={THREE_UNIFORM} />
      </Layer>
    </Panel>
  );
}

const CATCH_POSE: Pose = {
  head: [102, 66],
  tilt: -24,
  facing: "right",
  nearArm: {
    joints: [
      [88, 86],
      [116, 74],
      [134, 50],
    ],
  },
  farArm: {
    joints: [
      [111, 80],
      [122, 54],
      [128, 34],
    ],
    fingers: -40,
  },
  nearLeg: {
    joints: [
      [66, 124],
      [82, 152],
      [56, 168],
    ],
    toes: 100,
  },
  farLeg: {
    joints: [
      [78, 124],
      [50, 140],
      [24, 132],
    ],
    toes: 160,
  },
};
const CATCH_UNIFORM: Uniform = {
  sport: "football",
  skin: BROWN_SKIN,
  jersey: HONOLULU,
  pants: SILVER,
  helmet: SILVER,
  socks: HONOLULU,
  shoes: BLACK,
  gloves: WHITE,
  trim: "#ffffff",
};

/** A leaping touchdown catch at the back of the end zone. */
export function TouchdownCatch() {
  return (
    <Panel sky="#aeb8c2" disc="#f7f9fb" at={[112, 82]}>
      <Crowd y={150} />
      <Turf y={170}>
        <path d="M-200 184 H400" stroke="#fff" strokeWidth="5" />
      </Turf>
      <Shape paths={["M172 158 H182 V188 H172 Z"]} color="#ff6a1f" shade="#b9400a" />
      <Layer depth={FRONT}>
        <Streaks
          lines={[
            [172, 10, 184, 4],
            [176, 22, 190, 17],
            [164, 4, 170, 1],
          ]}
        />
        <Athlete pose={CATCH_POSE} uniform={CATCH_UNIFORM}>
          <Football x={150} y={28} turn={-28} r={16} />
        </Athlete>
      </Layer>
    </Panel>
  );
}

const THROW_POSE: Pose = {
  head: [98, 52],
  tilt: -6,
  facing: "right",
  nearArm: {
    joints: [
      [80, 78],
      [54, 72],
      [50, 46],
    ],
    fingers: -80,
  },
  farArm: {
    joints: [
      [108, 78],
      [134, 82],
      [154, 70],
    ],
  },
  nearLeg: {
    joints: [
      [80, 122],
      [66, 148],
      [40, 168],
    ],
    toes: 30,
  },
  farLeg: {
    joints: [
      [93, 122],
      [118, 142],
      [126, 172],
    ],
  },
};
const THROW_UNIFORM: Uniform = {
  sport: "football",
  skin: LIGHT_SKIN,
  jersey: HONOLULU,
  pants: SILVER,
  helmet: SILVER,
  socks: HONOLULU,
  shoes: BLACK,
  trim: "#ffffff",
};

/** A quarterback about to let a touchdown pass go. */
export function TouchdownPass() {
  return (
    <Panel sky="#0a2a44" disc="#b0b7bc" at={[92, 82]}>
      <Crowd y={146} />
      <Turf y={164}>
        <path d="M30 164 l-48 108 M100 164 v108 M170 164 l48 108" stroke="#fff" strokeWidth="4" />
      </Turf>
      <Layer depth={FRONT}>
        <Athlete pose={THROW_POSE} uniform={THROW_UNIFORM}>
          <Football x={49} y={29} turn={-20} r={16} />
        </Athlete>
      </Layer>
    </Panel>
  );
}

const RUN_POSE: Pose = {
  head: [128, 58],
  tilt: 10,
  facing: "right",
  nearArm: {
    joints: [
      [104, 78],
      [100, 104],
      [124, 102],
    ],
  },
  farArm: {
    joints: [
      [126, 82],
      [148, 92],
      [162, 76],
    ],
  },
  nearLeg: {
    joints: [
      [90, 118],
      [120, 130],
      [108, 158],
    ],
    toes: 50,
  },
  farLeg: {
    joints: [
      [96, 122],
      [74, 142],
      [84, 172],
    ],
    toes: 20,
  },
};
const RUN_UNIFORM: Uniform = {
  sport: "football",
  skin: DARK_SKIN,
  jersey: WHITE,
  pants: SILVER,
  helmet: SILVER,
  socks: HONOLULU,
  shoes: BLACK,
  trim: "#0a86cc",
};
const TACKLER_POSE: Pose = {
  head: [36, 128],
  tilt: 24,
  facing: "right",
  nearArm: {
    joints: [
      [18, 146],
      [42, 156],
      [62, 150],
    ],
  },
  farArm: {
    joints: [
      [24, 134],
      [48, 138],
      [66, 130],
    ],
  },
  nearLeg: {
    joints: [
      [-24, 160],
      [-50, 166],
      [-70, 170],
    ],
  },
  farLeg: {
    joints: [
      [-20, 152],
      [-50, 156],
      [-70, 160],
    ],
  },
};
const TACKLER_UNIFORM: Uniform = {
  sport: "football",
  skin: TAN_SKIN,
  jersey: BLACK,
  pants: BLACK,
  helmet: BLACK,
  socks: BLACK,
  shoes: BLACK,
  trim: "#c6ced6",
};

/** A shifty running back cutting away from a diving tackler, with the goal line just ahead. */
export function TouchdownRun() {
  return (
    <Panel sky="#0076b6" disc="#0a2a44" at={[118, 88]}>
      <Crowd y={140} />
      <Turf y={158}>
        <path d="M164 158 H400 V326 H260 Z" fill="#0a86cc" />
        <path d="M164 158 L260 326" stroke="#fff" strokeWidth="6" />
      </Turf>
      <Layer depth={FRONT}>
        <Streaks
          lines={[
            [48, 66, 80, 70],
            [40, 82, 74, 84],
            [54, 98, 76, 98],
          ]}
        />
        <Athlete pose={TACKLER_POSE} uniform={TACKLER_UNIFORM} />
        <Athlete pose={RUN_POSE} uniform={RUN_UNIFORM}>
          <Football x={126} y={96} turn={-24} r={15} />
        </Athlete>
      </Layer>
    </Panel>
  );
}

const DIVE_POSE: Pose = {
  head: [118, 92],
  tilt: -6,
  facing: "right",
  nearArm: {
    joints: [
      [98, 112],
      [112, 134],
      [134, 142],
    ],
  },
  farArm: {
    joints: [
      [106, 98],
      [134, 88],
      [154, 76],
    ],
  },
  nearLeg: {
    joints: [
      [56, 124],
      [40, 148],
      [16, 142],
    ],
    toes: 160,
  },
  farLeg: {
    joints: [
      [56, 114],
      [28, 116],
      [6, 102],
    ],
    toes: 200,
  },
};
const DIVE_UNIFORM: Uniform = {
  sport: "baseball",
  skin: BROWN_SKIN,
  jersey: NAVY,
  pants: WHITE,
  helmet: NAVY,
  socks: NAVY,
  shoes: BLACK,
  trim: "#fa4616",
};

/** An outfielder laid out flat to rob a hit. */
export function DivingCatch() {
  return (
    <Panel sky="#fa4616" disc="#fbe9d2" at={[120, 88]}>
      <Crowd y={132} />
      <Turf y={166} />
      <Layer depth={FRONT}>
        <Streaks
          lines={[
            [20, 78, 62, 84],
            [10, 92, 30, 94],
            [44, 68, 78, 74],
          ]}
        />
        <Athlete pose={DIVE_POSE} uniform={DIVE_UNIFORM} />
        <g transform="translate(156 74) rotate(-30)">
          <Shape
            paths={["M-6 -8 Q0 -20 14 -20 Q30 -18 30 -2 Q30 14 14 16 Q0 16 -6 8 Z"]}
            color="#b5652b"
            shade="#74390f"
          >
            <path d="M14 -20 L12 -6 M22 -18 L17 -5 M29 -10 L19 -2" stroke={INK} strokeWidth="1.8" />
          </Shape>
          <Baseball x={18} y={2} r={8} />
        </g>
      </Layer>
    </Panel>
  );
}

const CROSSOVER_POSE: Pose = {
  head: [82, 56],
  tilt: -4,
  facing: "left",
  nearArm: {
    joints: [
      [106, 80],
      [122, 102],
      [106, 120],
    ],
    fingers: 120,
  },
  farArm: {
    joints: [
      [84, 80],
      [62, 92],
      [44, 82],
    ],
  },
  nearLeg: {
    joints: [
      [118, 122],
      [92, 142],
      [104, 170],
    ],
  },
  farLeg: {
    joints: [
      [126, 120],
      [146, 146],
      [168, 170],
    ],
    toes: 150,
  },
};
const CROSSOVER_UNIFORM: Uniform = {
  sport: "basketball",
  skin: BROWN_SKIN,
  jersey: ROYAL,
  pants: ROYAL,
  helmet: ROYAL,
  socks: WHITE,
  shoes: RED,
  trim: "#dc1f3c",
};

/** A guard driving low to the floor with the dribble. */
export function Crossover() {
  return (
    <Panel sky="#c8102e" disc="#f2f5fa" at={[92, 86]}>
      <Crowd y={150} />
      <Court y={166} />
      <Layer depth={FRONT}>
        <Streaks
          lines={[
            [132, 60, 166, 56],
            [140, 76, 178, 74],
            [148, 92, 172, 92],
          ]}
        />
        <Athlete pose={CROSSOVER_POSE} uniform={CROSSOVER_UNIFORM} />
        <Streaks
          lines={[
            [76, 142, 80, 132],
            [62, 142, 60, 132],
          ]}
        />
        <Basketball x={70} y={162} turn={15} />
      </Layer>
    </Panel>
  );
}

const LAYUP_POSE: Pose = {
  head: [98, 68],
  tilt: 10,
  facing: "left",
  nearArm: {
    joints: [
      [108, 94],
      [84, 78],
      [72, 54],
    ],
    fingers: -110,
  },
  farArm: {
    joints: [
      [92, 92],
      [74, 106],
      [86, 120],
    ],
  },
  nearLeg: {
    joints: [
      [122, 134],
      [96, 144],
      [106, 172],
    ],
    toes: 140,
  },
  farLeg: {
    joints: [
      [116, 132],
      [142, 150],
      [168, 162],
    ],
    toes: 100,
  },
};
const LAYUP_UNIFORM: Uniform = {
  sport: "basketball",
  skin: TAN_SKIN,
  hair: "#2a1a12",
  jersey: WHITE,
  pants: WHITE,
  helmet: WHITE,
  socks: WHITE,
  shoes: ROYAL,
  trim: "#2a55d8",
};

/** A finger roll, laid in off the drive. */
export function FingerRoll() {
  return (
    <Panel sky="#1d42ba" disc="#c8102e" at={[96, 86]}>
      <Crowd y={174} />
      <g transform="scale(-1 1)">
        <Hoop x={-42} y={76} />
      </g>
      <Layer depth={FRONT}>
        <Streaks
          lines={[
            [150, 96, 180, 106],
            [146, 112, 184, 122],
            [158, 80, 178, 86],
          ]}
        />
        <Basketball x={62} y={38} turn={15} />
        <Athlete pose={LAYUP_POSE} uniform={LAYUP_UNIFORM} />
      </Layer>
    </Panel>
  );
}

const KICK_POSE: Pose = {
  head: [72, 52],
  tilt: 6,
  facing: "right",
  nearArm: {
    joints: [
      [60, 80],
      [38, 94],
      [20, 82],
    ],
  },
  farArm: {
    joints: [
      [80, 78],
      [102, 76],
      [118, 60],
    ],
  },
  nearLeg: {
    joints: [
      [82, 122],
      [110, 116],
      [138, 100],
    ],
    toes: -40,
  },
  farLeg: {
    joints: [
      [74, 122],
      [80, 148],
      [68, 174],
    ],
  },
};
const KICK_UNIFORM: Uniform = {
  sport: "football",
  skin: BROWN_SKIN,
  jersey: WHITE,
  pants: SILVER,
  helmet: SILVER,
  socks: HONOLULU,
  shoes: BLACK,
  trim: "#0a86cc",
};

/** A field goal, on its way between the posts. */
export function FieldGoal() {
  const posts = "M150 166 V112 M126 24 V112 H174 V24";
  return (
    <Panel sky="#0076b6" disc="#d3dae1" at={[92, 84]}>
      <Crowd y={148} />
      <Turf y={166} />
      <path d={posts} stroke={INK} strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d={posts} stroke="#ffc72e" strokeWidth="4.6" fill="none" strokeLinecap="round" />
      <Layer depth={FRONT}>
        <Streaks
          lines={[
            [146, 82, 148, 72],
            [154, 84, 155, 74],
            [138, 80, 141, 71],
          ]}
        />
        <Football x={151} y={48} turn={-70} />
        <Athlete pose={KICK_POSE} uniform={KICK_UNIFORM} />
      </Layer>
    </Panel>
  );
}

const STIFF_ARM_POSE: Pose = {
  head: [92, 56],
  tilt: -8,
  facing: "left",
  nearArm: {
    joints: [
      [116, 78],
      [126, 104],
      [104, 110],
    ],
  },
  farArm: {
    joints: [
      [96, 80],
      [72, 86],
      [48, 84],
    ],
  },
  nearLeg: {
    joints: [
      [124, 122],
      [98, 136],
      [110, 164],
    ],
    toes: 150,
  },
  farLeg: {
    joints: [
      [116, 122],
      [144, 142],
      [168, 160],
    ],
    toes: 120,
  },
};
const STIFF_ARM_UNIFORM: Uniform = {
  sport: "football",
  skin: BROWN_SKIN,
  jersey: WHITE,
  pants: SILVER,
  helmet: SILVER,
  socks: HONOLULU,
  shoes: BLACK,
  trim: "#0a86cc",
};
const DEFENDER_POSE: Pose = {
  head: [26, 84],
  tilt: -16,
  facing: "right",
  nearArm: {
    joints: [
      [4, 112],
      [24, 130],
      [46, 122],
    ],
  },
  farArm: {
    joints: [
      [18, 108],
      [30, 116],
      [50, 106],
    ],
  },
  nearLeg: {
    joints: [
      [-6, 152],
      [18, 164],
      [6, 188],
    ],
  },
  farLeg: {
    joints: [
      [2, 152],
      [-14, 172],
      [-34, 188],
    ],
  },
};
const DEFENDER_UNIFORM: Uniform = {
  sport: "football",
  skin: LIGHT_SKIN,
  jersey: BLACK,
  pants: BLACK,
  helmet: BLACK,
  socks: BLACK,
  shoes: BLACK,
  trim: "#c6ced6",
};

/** A ball carrier holding off a defender with a stiff arm. */
export function StiffArm() {
  return (
    <Panel sky="#0a2a44" disc="#0076b6" at={[104, 86]}>
      <Crowd y={142} />
      <Turf y={160} />
      <Layer depth={FRONT}>
        <Streaks
          lines={[
            [146, 66, 176, 62],
            [152, 84, 186, 82],
            [150, 102, 178, 102],
          ]}
        />
        <Athlete pose={DEFENDER_POSE} uniform={DEFENDER_UNIFORM} />
        <Athlete pose={STIFF_ARM_POSE} uniform={STIFF_ARM_UNIFORM}>
          <Football x={102} y={103} turn={20} r={15} />
        </Athlete>
      </Layer>
    </Panel>
  );
}
