// Sports scenes stacked down the empty space under the side columns (art/SportsScenes.tsx). Just for the look; hidden
// from screen readers. Only the scenes that fit show, so they never make the page longer (home.css). The left column
// has the most room, so it gets the most scenes.

import "./home.css";
import {
  Crossover,
  DivingCatch,
  Dunk,
  HomeRun,
  ThreePointer,
  TouchdownCatch,
  TouchdownPass,
  TouchdownRun,
} from "./art/SportsScenes";

const SCENES = {
  left: [HomeRun, Dunk, TouchdownPass, Crossover, DivingCatch],
  right: [ThreePointer, TouchdownCatch, TouchdownRun],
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
