// Action shots for the empty spots at the bottom of the side columns (art/Action.tsx). Just for the look; hidden
// from screen readers.

import "./home.css";
import { HomeRunSwing, HoopSwish, TennisSmash, TopCornerStrike } from "./art/Action";

export function SideDecor({ side }: { side: "left" | "right" }) {
  return (
    <div className={`side-decor side-decor-${side}`} aria-hidden="true">
      {side === "left" ? (
        <>
          <HomeRunSwing id="deco-swing" size={180} />
          <TopCornerStrike id="deco-strike" size={180} />
        </>
      ) : (
        <>
          <HoopSwish id="deco-swish" size={180} />
          <TennisSmash id="deco-smash" size={180} />
        </>
      )}
    </div>
  );
}
