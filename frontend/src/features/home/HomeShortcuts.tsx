// Under "Up next" on the left: the business's shortcuts (they open in a new tab; Card Ladder until it picks its own
// in Settings › My business) and three drawn sports balls that are there for the look. Our own pictures, no outside
// logos.

import { useLoad } from "../bookkeeping/useLoad";
import { loadHomeLinks } from "../settings/businessApi";
import "./home.css";
import { Baseball, Basketball, Football } from "./art/Balls";

export function HomeShortcuts() {
  const links = useLoad(loadHomeLinks);
  return (
    <div className="home-shortcuts">
      {links.data?.map((link, index) => (
        <a key={index} className="home-shortcut" href={link.url} target="_blank" rel="noreferrer">
          <span className="home-shortcut-icon" aria-hidden="true">
            📈
          </span>
          <span>
            <span className="home-shortcut-title">{link.title}</span>
            <span className="home-shortcut-note">{link.note} ↗</span>
          </span>
        </a>
      ))}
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
