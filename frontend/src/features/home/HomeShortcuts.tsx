// Under "Up next" on the left: quick links. Card Ladder (price checks) opens in a new tab; the three sport balls
// open the inventory database. Our own badges, no outside logos.

import "./home.css";

const SPORTS = [
  { icon: "🏈", label: "Football" },
  { icon: "⚾", label: "Baseball" },
  { icon: "🏀", label: "Basketball" },
];

export function HomeShortcuts({ goInventory }: { goInventory: () => void }) {
  return (
    <div className="home-shortcuts">
      <a className="home-shortcut card-ladder" href="https://www.cardladder.com" target="_blank" rel="noreferrer">
        <span className="home-shortcut-icon" aria-hidden="true">
          📈
        </span>
        <span>
          <span className="home-shortcut-title">Card Ladder</span>
          <span className="home-shortcut-note">Check sold prices ↗</span>
        </span>
      </a>
      <div className="home-sports">
        {SPORTS.map((sport) => (
          <button key={sport.label} className="home-sport" onClick={goInventory} title={`${sport.label} cards`}>
            <span className="home-sport-ball" aria-hidden="true">
              {sport.icon}
            </span>
            <span className="home-sport-label">{sport.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
