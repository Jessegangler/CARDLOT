// Pictures for the empty bottom of the home page's side columns: drawn sports gear (art/Gear.tsx, art/Balls.tsx),
// arranged in small still-life groups. Just for the look; hidden from screen readers.

import "./home.css";
import { Baseball, Basketball } from "./art/Balls";
import { BaseballBat, HockeyPuck, HockeyStick, SoccerBall, TennisBall, TennisRacket } from "./art/Gear";

export function SideDecor({ side }: { side: "left" | "right" }) {
  if (side === "left") {
    return (
      <div className="side-decor side-decor-left" aria-hidden="true">
        <div className="gear-scene">
          <span className="gear bat">
            <BaseballBat id="deco-bat" size={190} />
          </span>
          <span className="gear bat-ball">
            <Baseball id="deco-bat-ball" size={58} />
          </span>
        </div>
        <div className="gear-scene short">
          <span className="gear soccer">
            <SoccerBall id="deco-soccer" size={104} />
          </span>
        </div>
        <div className="gear-scene">
          <span className="gear racket">
            <TennisRacket id="deco-racket" size={180} />
          </span>
          <span className="gear tennis-ball">
            <TennisBall id="deco-tennis-ball" size={46} />
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="side-decor side-decor-right" aria-hidden="true">
      <div className="gear-scene">
        <span className="gear stick">
          <HockeyStick id="deco-stick" size={190} />
        </span>
        <span className="gear puck">
          <HockeyPuck id="deco-puck" size={62} />
        </span>
        <span className="gear hoop-ball">
          <Basketball id="deco-basketball" size={72} />
        </span>
      </div>
    </div>
  );
}
