// Under "Up next" on the left: a Card Ladder link (sold-price checks, opens in a new tab) and three big sport
// balls that are there for the look. Our own badges, no outside logos.

import "./home.css";

const BALLS = ["🏈", "⚾", "🏀"];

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
        {BALLS.map((ball, index) => (
          <span key={ball} className={`home-sport-ball ball-${index}`}>
            {ball}
          </span>
        ))}
      </div>
    </div>
  );
}
