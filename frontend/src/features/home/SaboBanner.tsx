// Sabo on Home, full length with her horse, between the charts and the to-do lists, with a word from her and a
// button that opens Sabo. Her tips are mock-ups for now.
// BACKEND (Sabo on Home): GET /api/sabo/tips?limit=3 -> [{text, link}], from the nightly price check.

import { useState } from "react";
import type { AppLink } from "../operations/history/historyLinks";
import { SaboRanch } from "./art/SaboRanch";
import "./home.css";

const TIPS: { text: string; link: AppLink; button: string }[] = [
  {
    text: "3 cards you're holding are selling for 30% or more over what we paid. Want me to draft the listings?",
    link: { screen: "sabo" },
    button: "Show me",
  },
  {
    text: "The Saginaw show lot is 60% paid back. Two more good sales and it's all profit.",
    link: { screen: "inventory", tab: "lots" },
    button: "Open Lots",
  },
  {
    text: "6 listings have sat 30 days or more. A 10% price drop usually gets them moving.",
    link: { screen: "inventory", tab: "db" },
    button: "See them",
  },
];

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

export function SaboBanner({ me, goTo }: { me: string; goTo: (link: AppLink) => void }) {
  const [tip, setTip] = useState(0);
  const current = TIPS[tip];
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
          <b>Howdy, {me || "partner"}!</b> {current.text}
        </div>
        <div className="sabo-banner-actions">
          <button className="btn sabo-btn" onClick={() => goTo(current.link)}>
            {current.button}
          </button>
          <button className="btn2 sabo-btn2" onClick={() => setTip((tip + 1) % TIPS.length)}>
            Next tip
          </button>
          <button className="btn2 sabo-btn2" onClick={() => goTo({ screen: "sabo" })}>
            Ask Sabo
          </button>
        </div>
        <div className="sabo-banner-note">Mock-up tips.</div>
      </div>
    </section>
  );
}
