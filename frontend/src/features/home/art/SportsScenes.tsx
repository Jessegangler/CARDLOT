// Square comic-style sports scenes for the side columns of Home (SideDecor.tsx): football, basketball and baseball.
// Every scene is the same recipe: a two-colour burst, a dotted shadow, the ground, a made-up player (figure.tsx) and
// the ball. Just for the look. To add one, write a scene here and list it in SideDecor.tsx.

import { useId, type CSSProperties, type ReactNode } from "react";
import { Athlete, Shape, type Pose, type Tone, type Uniform } from "./figure";
import { INK, spot } from "./figureShapes";

const LIGHT_SKIN: Tone = ["#f0b98d", "#c98456"];
const TAN_SKIN: Tone = ["#c98a5b", "#99603a"];
const BROWN_SKIN: Tone = ["#96603c", "#693d22"];
const DARK_SKIN: Tone = ["#6f4428", "#4a2a17"];

const WHITE: Tone = ["#ffffff", "#c3cde0"];
const BLACK: Tone = ["#333a52", "#1b2034"];
const RED: Tone = ["#e5293e", "#a5132a"];
const BLUE: Tone = ["#2f6bed", "#173f9e"];
const SKY: Tone = ["#2a9be8", "#14609f"];
const GOLD: Tone = ["#ffc72e", "#d38a10"];
const GREEN: Tone = ["#1fa35c", "#0f6a39"];
const PURPLE: Tone = ["#7a45d6", "#4b2494"];
const SILVER: Tone = ["#d5dce8", "#93a0b8"];

/** How many rays the burst behind each player has. */
const RAYS = 14;
/** Rays run well past the corners, so the burst fills the square wherever its centre is. */
const RAY_LENGTH = 320;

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
  /** The burst: its darker colour, its lighter colour, and where it comes from. */
  dark: string;
  light: string;
  from: [number, number];
  children: ReactNode;
}

/** The square every scene sits in: burst, dots in the corner, a white edge and an ink frame. */
function Panel({ dark, light, from: [x, y], children }: PanelProps) {
  const id = useId();
  const ray = (i: number) => {
    const edge = (half: number) => {
      const angle = ((i + half) * 2 * Math.PI) / RAYS;
      return `${(x + RAY_LENGTH * Math.cos(angle)).toFixed(1)} ${(y + RAY_LENGTH * Math.sin(angle)).toFixed(1)}`;
    };
    return `M${x} ${y} L${edge(0)} L${edge(0.5)} Z`;
  };
  return (
    <svg className="sports-scene" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <clipPath id={`${id}-frame`}>
          <rect x="5" y="5" width="190" height="190" rx="6" />
        </clipPath>
        <pattern id={`${id}-dots`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <circle cx="3.5" cy="3.5" r="1.7" fill={INK} />
        </pattern>
        <linearGradient id={`${id}-fade`} x1="1" y1="0" x2="0.35" y2="0.7">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <mask id={`${id}-corner`}>
          <rect width="200" height="200" fill={`url(#${id}-fade)`} />
        </mask>
      </defs>
      <rect width="200" height="200" rx="10" fill={INK} />
      <rect x="2.5" y="2.5" width="195" height="195" rx="8" fill="#fff" />
      <g clipPath={`url(#${id}-frame)`}>
        <rect width="200" height="200" fill={dark} />
        <Layer depth={BACK}>
          <path d={Array.from({ length: RAYS }, (_, i) => ray(i)).join(" ")} fill={light} />
        </Layer>
        <rect width="200" height="200" fill={`url(#${id}-dots)`} mask={`url(#${id}-corner)`} opacity=".3" />
        {children}
      </g>
      <rect x="5" y="5" width="190" height="190" rx="6" fill="none" stroke={INK} strokeWidth="3" />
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

/** The dark row of heads behind the field. */
function Crowd({ y }: { y: number }) {
  return (
    <Layer depth={MIDDLE}>
      <g fill={INK} opacity=".45">
        <rect x="-20" y={y} width="240" height="80" />
        {Array.from({ length: 23 }, (_, i) => (
          <circle key={i} cx={-18 + i * 11} cy={y - (i % 3) * 2} r="6.4" />
        ))}
      </g>
    </Layer>
  );
}

function Turf({ y, children }: { y: number; children?: ReactNode }) {
  return (
    <g>
      <rect y={y} width="200" height={200 - y} fill="#2fa65a" />
      <path d={`M0 ${y} H200`} stroke={INK} strokeWidth="3" />
      {children}
    </g>
  );
}

function Court({ y }: { y: number }) {
  return (
    <g>
      <rect y={y} width="200" height={200 - y} fill="#e0a05a" />
      <path d={`M20 ${y} L0 200 M70 ${y} L58 200 M130 ${y} L142 200 M180 ${y} L200 200`} stroke="#b97a38" />
      <path d={`M0 ${y} H200`} stroke={INK} strokeWidth="3" />
    </g>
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
  helmet: RED,
  socks: RED,
  shoes: BLACK,
  gloves: RED,
  trim: "#e5293e",
};

/** A home-run swing: the ball jumping off the bat toward the seats. */
export function HomeRun() {
  return (
    <Panel dark="#123a9c" light="#2560dc" from={[160, 62]}>
      <Crowd y={140} />
      <rect y="164" width="200" height="36" fill="#c98046" />
      <path d="M0 164 H200" stroke={INK} strokeWidth="3" />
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
  jersey: RED,
  pants: RED,
  helmet: RED,
  socks: WHITE,
  shoes: WHITE,
  trim: "#ffffff",
};

/** A one-handed dunk, high above the floor. */
export function Dunk() {
  return (
    <Panel dark="#e0701a" light="#ffab38" from={[146, 40]}>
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
  jersey: WHITE,
  pants: WHITE,
  helmet: WHITE,
  socks: WHITE,
  shoes: GREEN,
  trim: "#1fa35c",
};

/** A jump shot from behind the three-point line, with the basket far off. */
export function ThreePointer() {
  return (
    <Panel dark="#0d7a4a" light="#1fa866" from={[40, 60]}>
      <Crowd y={148} />
      <Court y={164} />
      <path d="M0 176 Q96 172 104 200" stroke="#fff" strokeWidth="4" fill="none" />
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
  jersey: PURPLE,
  pants: WHITE,
  helmet: PURPLE,
  socks: PURPLE,
  shoes: BLACK,
  gloves: GOLD,
  trim: "#ffc72e",
};

/** A leaping touchdown catch at the back of the end zone. */
export function TouchdownCatch() {
  return (
    <Panel dark="#e09a12" light="#ffc93f" from={[150, 34]}>
      <Crowd y={150} />
      <Turf y={170}>
        <path d="M0 184 H200" stroke="#fff" strokeWidth="5" />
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
  jersey: RED,
  pants: WHITE,
  helmet: RED,
  socks: RED,
  shoes: WHITE,
  trim: "#ffffff",
};

/** A quarterback about to let a touchdown pass go. */
export function TouchdownPass() {
  return (
    <Panel dark="#13718f" light="#22a3c4" from={[54, 36]}>
      <Crowd y={146} />
      <Turf y={164}>
        <path d="M30 164 L14 200 M100 164 V200 M170 164 L186 200" stroke="#fff" strokeWidth="4" />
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
  jersey: SKY,
  pants: SILVER,
  helmet: SILVER,
  socks: SKY,
  shoes: BLACK,
  trim: "#ffffff",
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
  jersey: GOLD,
  pants: BLACK,
  helmet: BLACK,
  socks: BLACK,
  shoes: BLACK,
  trim: "#ffc72e",
};

/** A shifty running back cutting away from a diving tackler, with the goal line just ahead. */
export function TouchdownRun() {
  return (
    <Panel dark="#c81f3a" light="#ee4a55" from={[120, 90]}>
      <Crowd y={140} />
      <Turf y={158}>
        <path d="M164 158 H200 V200 H188 Z" fill="#1c7b3f" />
        <path d="M164 158 L188 200" stroke="#fff" strokeWidth="6" />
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
  jersey: BLUE,
  pants: WHITE,
  helmet: BLUE,
  socks: BLUE,
  shoes: BLACK,
  trim: "#ffc72e",
};

/** An outfielder laid out flat to rob a hit. */
export function DivingCatch() {
  return (
    <Panel dark="#4a2596" light="#7443cc" from={[164, 64]}>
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
  jersey: GOLD,
  pants: GOLD,
  helmet: GOLD,
  socks: WHITE,
  shoes: PURPLE,
  trim: "#7a45d6",
};

/** A guard driving low to the floor with the dribble. */
export function Crossover() {
  return (
    <Panel dark="#1c2f86" light="#3b57c9" from={[70, 90]}>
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
