// The one figure every sports scene on Home is drawn with (art/SportsScenes.tsx), so the set shares a style: thick
// ink outlines, flat colours and one hard-edged shadow. A scene says where the joints are; this file adds the body,
// the uniform and the headgear. The players are made up: no real faces, names, numbers or team marks.

import { useId, type ReactNode } from "react";
import { angleOf, between, INK, limb, spot, type Point } from "./figureShapes";

/** Where the light comes from: the lit colour is shifted this way, which leaves the shadow on the other side. */
const LIGHT_SHIFT = "translate(-2.2 -2.2)";

/** How far along the upper arm a sleeve reaches, and along the thigh a pair of shorts. */
const SLEEVE_REACH = 0.5;
const SHORTS_REACH = 0.85;
/** How far down the shin football and baseball pants reach before the sock starts. */
const PANTS_REACH = 0.3;

/** A stripe straight across a limb from a to b, `t` of the way along. The shape it is on cuts off its ends. */
function Band({ a, b, t, width, color }: { a: Point; b: Point; t: number; width: number; color: string }) {
  const [x, y] = between(a, b, t);
  return (
    <rect
      x={-width / 2}
      y="-20"
      width={width}
      height="40"
      fill={color}
      transform={`translate(${x} ${y}) rotate(${angleOf(a, b)})`}
    />
  );
}

interface ShapeProps {
  /** Paths drawn as one shape, with one outline around all of them. */
  paths: string[];
  color: string;
  shade: string;
  /** Extra marks, cut off at the edge of the shape. */
  children?: ReactNode;
}

/** One inked shape: the outline, the shadow colour, then the lit colour shifted toward the light. */
export function Shape({ paths, color, shade, children }: ShapeProps) {
  const clip = useId();
  const each = (props: object) => paths.map((d, i) => <path key={i} d={d} {...props} />);
  return (
    <g>
      <clipPath id={clip}>{each({})}</clipPath>
      {each({ fill: INK, stroke: INK, strokeWidth: 4.4, strokeLinejoin: "round" })}
      {each({ fill: shade })}
      <g clipPath={`url(#${clip})`}>
        <g transform={LIGHT_SHIFT}>{each({ fill: color })}</g>
        {children}
      </g>
    </g>
  );
}

export type Tone = [color: string, shade: string];

export interface Uniform {
  sport: "basketball" | "football" | "baseball";
  skin: Tone;
  hair?: string;
  jersey: Tone;
  pants: Tone;
  helmet: Tone;
  socks: Tone;
  shoes: Tone;
  gloves?: Tone;
  trim: string;
}

export interface Limb {
  /** Shoulder or hip, then elbow or knee, then wrist or ankle. */
  joints: [Point, Point, Point];
  /** Legs only: which way the toes point, in degrees (0 is right, 90 is down). */
  toes?: number;
  /** Arms only: which way the fingers point, in degrees. Straight on from the forearm when left out. */
  fingers?: number;
}

export interface Pose {
  /** Centre of the head, its tilt in degrees, and which way the player faces. */
  head: Point;
  tilt?: number;
  facing: "left" | "right";
  /** Near means on the viewer's side. */
  nearArm: Limb;
  farArm: Limb;
  nearLeg: Limb;
  farLeg: Limb;
}

function Hand({ at, angle, tone }: { at: Point; angle: number; tone: Tone }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]}) rotate(${angle})`}>
      <Shape
        paths={[
          limb([0, 0], [5, 0], 4, 5, 4.6),
          limb([4, -3.4], [11, -4.4], 1.9, 1.9, 1.6),
          limb([5, -0.6], [12.6, -0.8], 1.9, 1.9, 1.6),
          limb([4, 2.6], [11.4, 3], 1.9, 1.9, 1.6),
          limb([1, 3], [6, 8], 2, 2, 1.6),
        ]}
        color={tone[0]}
        shade={tone[1]}
      />
    </g>
  );
}

function Arm({ arm, uniform }: { arm: Limb; uniform: Uniform }) {
  const [shoulder, elbow, wrist] = arm.joints;
  const { skin, jersey, sport } = uniform;
  const cuff = between(shoulder, elbow, SLEEVE_REACH);
  return (
    <g>
      <Hand at={wrist} angle={arm.fingers ?? angleOf(elbow, wrist)} tone={uniform.gloves ?? skin} />
      <Shape
        paths={[limb(shoulder, elbow, 6.4, 7.4, 5.2), limb(elbow, wrist, 5.2, 6.4, 3.6)]}
        color={skin[0]}
        shade={skin[1]}
      />
      {sport === "basketball" ? null : (
        <Shape paths={[limb(shoulder, cuff, 9, 9, 8.4)]} color={jersey[0]} shade={jersey[1]}>
          <Band a={shoulder} b={cuff} t={1} width={5} color={uniform.trim} />
        </Shape>
      )}
    </g>
  );
}

function Shoe({ at, toes, tone, flip }: { at: Point; toes: number; tone: Tone; flip: boolean }) {
  return (
    <g transform={`translate(${at[0]} ${at[1]}) rotate(${toes}) scale(1 ${flip ? -1 : 1})`}>
      <Shape paths={["M-6 -5 Q0 -7 5 -4 Q10 0 16 1 Q20 3 19 7 L-6 7 Q-8 1 -6 -5 Z"]} color={tone[0]} shade={tone[1]}>
        <path d="M-9 5 H22 V9 H-9 Z" fill="#fff" />
      </Shape>
    </g>
  );
}

function Leg({ leg, uniform, facing }: { leg: Limb; uniform: Uniform; facing: Pose["facing"] }) {
  const [hip, knee, ankle] = leg.joints;
  const { pants, skin, socks, sport, trim } = uniform;
  const shin = limb(knee, ankle, 6.6, 7.8, 4.2);
  const toes = leg.toes ?? (facing === "right" ? 0 : 180);
  const shoe = <Shoe at={ankle} toes={toes} tone={uniform.shoes} flip={facing === "left"} />;
  if (sport === "basketball") {
    const hem = between(hip, knee, SHORTS_REACH);
    return (
      <g>
        {shoe}
        <Shape paths={[limb(hip, knee, 9, 9.6, 6.6), shin]} color={skin[0]} shade={skin[1]}>
          <Band a={knee} b={ankle} t={1} width={20} color={socks[0]} />
        </Shape>
        <Shape paths={[limb(hip, hem, 11, 11.5, 11.4)]} color={pants[0]} shade={pants[1]}>
          <Band a={hip} b={hem} t={1.12} width={5} color={trim} />
        </Shape>
      </g>
    );
  }
  return (
    <g>
      {shoe}
      <Shape paths={[shin]} color={socks[0]} shade={socks[1]} />
      <Shape
        paths={[limb(hip, knee, 10.6, 11, 7.4), limb(knee, between(knee, ankle, PANTS_REACH), 7.4, 8, 7.4)]}
        color={pants[0]}
        shade={pants[1]}
      >
        <path d={`M${hip.join(" ")} L${knee.join(" ")}`} stroke={trim} strokeWidth="2.6" fill="none" />
      </Shape>
    </g>
  );
}

function Torso({ pose, uniform }: { pose: Pose; uniform: Uniform }) {
  const [near, far] = [pose.nearArm.joints[0], pose.farArm.joints[0]];
  const [nearHip, farHip] = [pose.nearLeg.joints[0], pose.farLeg.joints[0]];
  const chest = between(near, far, 0.5);
  const hips = between(nearHip, farHip, 0.5);
  const waist = between(chest, hips, 0.82);
  const pads = uniform.sport === "football" ? 10.5 : 7;
  const { jersey, pants, skin, trim } = uniform;
  return (
    <g>
      <Shape paths={[limb(chest, between(chest, pose.head, 0.75), 6, 5.5, 5)]} color={skin[0]} shade={skin[1]} />
      <Shape paths={[limb(nearHip, farHip, 10.4, 10.4, 10.4)]} color={pants[0]} shade={pants[1]} />
      <Shape
        paths={[
          limb(near, far, pads, pads, pads),
          limb(chest, waist, 14, 13, 11),
          limb(near, waist, pads, 9.5, 9),
          limb(far, waist, pads, 9.5, 9),
        ]}
        color={jersey[0]}
        shade={jersey[1]}
      >
        <path d={spot(between(chest, pose.head, 0.42), 7.4)} fill={trim} />
      </Shape>
    </g>
  );
}

/** The head in profile, facing right, before it is tilted or turned round. */
function Head({ uniform }: { uniform: Uniform }) {
  const { skin, helmet, sport, trim, hair = INK } = uniform;
  return (
    <g>
      <Shape
        paths={["M-8 -3 C-9 -12 8 -13 9 -4 L11.6 1 L9.4 2.4 L9 8 Q7 12 1.5 11.4 L-5 7 Z"]}
        color={skin[0]}
        shade={skin[1]}
      />
      <path d="M4 -3.4 L8.6 -2.6" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M5.6 -0.9 L7.8 -0.6" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      <path d="M4.4 6 Q6.6 5 9 5.6 L8.6 8 Q6 8.4 4.4 6 Z" fill="#fff" stroke={INK} strokeWidth="1" />
      {sport === "basketball" ? (
        <>
          <Shape
            paths={["M-7 6 C-13 -4 -9 -14 1 -13.6 C7 -13.4 10 -9 9.4 -5.4 L3 -6.4 L0.4 -1 L-2.4 -1.4 L-3 4 Z"]}
            color={hair}
            shade={hair}
          />
          <path d="M-9.4 -5 Q0 -9.6 9.6 -6.2" stroke={trim} strokeWidth="3.2" fill="none" />
          <path d={spot([-1.6, 1.6], 2)} fill={skin[1]} />
        </>
      ) : null}
      {sport === "baseball" ? (
        <Shape
          paths={["M-10.4 2 C-13 -14 7 -17 10 -5 L18 -3.4 Q19 -1 16 -1 L3.4 -3.4 L2 4.6 Q-1 8 -4.4 5 L-5 2 Z"]}
          color={helmet[0]}
          shade={helmet[1]}
        >
          <path d="M-6 -8 Q-2 -12.4 3 -11.6" stroke="#fff" strokeWidth="1.8" opacity=".7" fill="none" />
        </Shape>
      ) : null}
      {sport === "football" ? (
        <>
          <Shape
            paths={["M10.4 -5.6 C7 -17 -14.6 -17 -14.4 0 C-14.4 7 -10 11.4 -3 11.6 L1 9.6 L1.4 1.6 L4 -2.6 Z"]}
            color={helmet[0]}
            shade={helmet[1]}
          >
            <path d="M-15 0 C-15 -16 4 -18 11 -6" stroke={trim} strokeWidth="5" fill="none" />
          </Shape>
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {[
              { stroke: INK, strokeWidth: 4.4 },
              { stroke: "#f2f5fb", strokeWidth: 1.9 },
            ].map((line) => (
              <path key={line.stroke} d="M0 4.4 L14.6 2.6 L14 10.6 Q8 14 0 10.6 M14.4 6.6 L1 7.6" {...line} />
            ))}
          </g>
        </>
      ) : null}
    </g>
  );
}

interface AthleteProps {
  pose: Pose;
  uniform: Uniform;
  /** What the player holds, drawn behind the near hand. */
  children?: ReactNode;
}

/** A whole player, drawn from the far side to the near side. */
export function Athlete({ pose, uniform, children }: AthleteProps) {
  const flip = pose.facing === "left" ? -1 : 1;
  return (
    <g>
      <Arm arm={pose.farArm} uniform={uniform} />
      <Leg leg={pose.farLeg} uniform={uniform} facing={pose.facing} />
      <Leg leg={pose.nearLeg} uniform={uniform} facing={pose.facing} />
      <Torso pose={pose} uniform={uniform} />
      <g transform={`translate(${pose.head[0]} ${pose.head[1]}) rotate(${pose.tilt ?? 0}) scale(${flip} 1)`}>
        <Head uniform={uniform} />
      </g>
      {children}
      <Arm arm={pose.nearArm} uniform={uniform} />
    </g>
  );
}
