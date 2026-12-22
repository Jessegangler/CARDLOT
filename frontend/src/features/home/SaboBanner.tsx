// Sabo on Home, full length with her horse, between the charts and the to-do lists, with a word from her and a
// button that opens Sabo. Her tips come from the lots and listings on record (ownNews.ts).
// BACKEND (Sabo on Home): what our cards sell for now, from eBay's sold prices, for the tip on what to list next.

import { useState } from "react";
import type { AppLink } from "../operations/history/historyLinks";
import { NotConnected } from "../../lib/NotConnected";
import { SaboRanch } from "./art/SaboRanch";
import type { Tip } from "./ownNews";
import "./home.css";

/** A little horseshoe either side of Sabo's name. */
function Horseshoe() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5 21 Q2 10 6 5 Q12 -1 18 5 Q22 10 19 21 L15 21 Q17 11 14 8 Q12 6 10 8 Q7 11 9 21 Z"
        fill="#b8c2d3"
        stroke="#6b7486"
        strokeWidth="1"
      />
      {[
        [6.5, 16],
        [6.4, 10],
        [17.5, 16],
        [17.6, 10],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="0.9" fill="#4b5263" />
      ))}
    </svg>
  );
}

interface SaboBannerProps {
  me: string;
  tips: Tip[];
  goTo: (link: AppLink) => void;
}

export function SaboBanner({ me, tips, goTo }: SaboBannerProps) {
  const [turn, setTurn] = useState(0);
  // After the last tip comes the note about the one that can't be given yet.
  const tip: Tip | undefined = tips[turn % (tips.length + 1)];
  return (
    <section className="card sabo-banner">
      <div className="sabo-banner-art">
        <SaboRanch id="home-sabo" width={460} />
      </div>
      <div className="sabo-banner-talk">
        <div className="sabo-banner-name">
          <Horseshoe />
          Sabo
          <Horseshoe />
        </div>
        <div className="sabo-banner-sub">Your partner on the card trail</div>
        <div className="sabo-bubble">
          <b>Howdy, {me || "partner"}!</b>{" "}
          {tip ? (
            tip.text
          ) : (
            <NotConnected kind="build" what="Cards selling for more than we paid will show here." plan={153} />
          )}
        </div>
        <div className="sabo-banner-actions">
          {tip ? (
            <button className="btn sabo-btn" onClick={() => goTo(tip.link)}>
              {tip.button}
            </button>
          ) : null}
          {tips.length > 0 ? (
            <button className="btn2 sabo-btn2" onClick={() => setTurn(turn + 1)}>
              Next tip
            </button>
          ) : null}
          <button className="btn2 sabo-btn2" onClick={() => goTo({ screen: "sabo" })}>
            Ask Sabo
          </button>
          <button className="btn2 sabo-btn2" onClick={() => goTo({ screen: "ops", ops: "track" })}>
            What feeds this?
          </button>
        </div>
      </div>
    </section>
  );
}
