// Under "Up next" on the left: a Card Ladder link (sold-price checks, opens in a new tab) and three drawn sports
// balls that are there for the look. Our own pictures, no outside logos.

import "./home.css";
import { Baseball, Basketball, Football } from "./art/Balls";

export function HomeShortcuts() {
  return (
    <div className="home-shortcuts">
      <a className="home-shortcut" href="https://www.cardladder.com" target="_blank" rel="noreferrer">
        <span className="home-shortcut-icon" aria-hidden="true">
          📈
        </span>
        <span>
          <span className="home-shortcut-title">Card Ladder</span>
          <span className="home-shortcut-note">Check sold prices ↗</span>
        </span>
      </a>
      <div className="home-sports" aria-hidden="true">
        <span className="home-sport-ball ball-0">
          <Football size={62} id="home-football" />
        </span>
        <span className="home-sport-ball ball-1">
          <Baseball size={62} id="home-baseball" />
        </span>
        <span className="home-sport-ball ball-2">
          <Basketball size={62} id="home-basketball" />
        </span>
      </div>
    </div>
  );
}
