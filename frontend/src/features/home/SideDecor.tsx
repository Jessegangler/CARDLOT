// Pictures for the empty spots on the home page: drawn sports gear and scenes (art/Gear.tsx, art/Scenes.tsx).
// Side columns get still-life groups and scenes; the main column gets the night-game banner. Just for the look;
// hidden from screen readers.

import "./home.css";
import { Baseball } from "./art/Balls";
import { BaseballBat, TennisBall, TennisRacket } from "./art/Gear";
import { FieldGoalBanner, GolfGreen, HockeyGoal, HoopShot, SoccerGoal, Trophy } from "./art/Scenes";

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
        <div className="scene">
          <SoccerGoal id="deco-soccer-goal" width={196} />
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
      <div className="scene">
        <HoopShot id="deco-hoop" width={196} />
      </div>
    </div>
  );
}

/** The bottom of the main column: the wide night-game picture, then a row of three scenes. */
export function GameDayBanner() {
  return (
    <div className="game-day" aria-hidden="true">
      <div className="game-day-banner">
        <FieldGoalBanner id="deco-field-goal" />
      </div>
      <div className="game-day-row">
        <div className="scene">
          <HockeyGoal id="deco-hockey-goal" width={220} />
        </div>
        <div className="scene">
          <Trophy id="deco-trophy" width={140} />
        </div>
        <div className="scene">
          <GolfGreen id="deco-golf" width={220} />
        </div>
      </div>
    </div>
  );
}
