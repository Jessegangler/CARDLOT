// The wall of sports scenes that fills the empty space under the side columns (art/SportsScenes.tsx). Just for the look;
// hidden from screen readers. As many show as fit, so they never make the page longer (home.css). The left column has
// the most room, so it gets the most scenes.

import "./home.css";
import {
  Crossover,
  DivingCatch,
  Dunk,
  FieldGoal,
  FingerRoll,
  HomeRun,
  StiffArm,
  ThreePointer,
  TouchdownCatch,
  TouchdownPass,
  TouchdownRun,
} from "./art/SportsScenes";

const SCENES = {
  left: [HomeRun, Dunk, TouchdownPass, DivingCatch, FingerRoll, FieldGoal, Crossover],
  right: [ThreePointer, TouchdownCatch, TouchdownRun, StiffArm],
};

export function SideDecor({ side }: { side: "left" | "right" }) {
  return (
    <div className="side-decor" aria-hidden="true">
      {SCENES[side].map((Scene) => (
        <Scene key={Scene.name} />
      ))}
    </div>
  );
}
