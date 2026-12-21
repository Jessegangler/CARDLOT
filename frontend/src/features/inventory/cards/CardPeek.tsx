// The little card picture that follows the mouse while hovering a card in a list (the card table, Recent sales).
// No photos yet, so it draws the card from its title: year, rookie tag, sport ball and name.
// BACKEND (issue #49): once cards have a front photo, show it here instead of the drawn card.

import { useState, type MouseEvent } from "react";
import "../inventory.css";
import { sportIcon } from "./cardEditLogic";

export interface PeekCard {
  title: string;
  sport?: string;
}

const COLORS: Record<string, [string, string]> = {
  Baseball: ["#1f4fd1", "#0a1f44"],
  Basketball: ["#e8590c", "#7a2b00"],
  Football: ["#2b8a3e", "#0b3d17"],
  Hockey: ["#1098ad", "#063f49"],
  Soccer: ["#7048e8", "#2b1a6b"],
};

/** Reads what it can from a title like "2025 Topps Chrome Ben Rice #139 (RC)". */
export function readTitle(title: string): { year: string; rookie: boolean; name: string } {
  const year = title.match(/\b(19|20)\d{2}(-\d{2})?\b/)?.[0] ?? "";
  const rookie = /\(RC\)|\bRC\b|rookie/i.test(title);
  const name = title
    .replace(year, "")
    .replace(/\(RC\)|\bRC\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return { year, rookie, name };
}

/** Handlers for a row, and the floating picture to render once anywhere. */
export function useCardPeek() {
  const [peek, setPeek] = useState<{ card: PeekCard; x: number; y: number } | null>(null);
  const on = (card: PeekCard) => ({
    onMouseEnter: (e: MouseEvent) => setPeek({ card, x: e.clientX, y: e.clientY }),
    onMouseMove: (e: MouseEvent) => setPeek({ card, x: e.clientX, y: e.clientY }),
    onMouseLeave: () => setPeek(null),
  });
  const picture = peek ? <CardPeek card={peek.card} x={peek.x} y={peek.y} /> : null;
  return { on, picture };
}

function CardPeek({ card, x, y }: { card: PeekCard; x: number; y: number }) {
  const { year, rookie, name } = readTitle(card.title);
  const colors = COLORS[card.sport ?? ""] ?? ["#39415a", "#111827"];
  // Keep it on screen: to the right of the mouse, or to the left near the right edge.
  const left = x + 190 > window.innerWidth ? x - 176 : x + 18;
  const top = Math.min(y + 12, window.innerHeight - 230);
  return (
    <div className="card-peek" style={{ left, top }} aria-hidden="true">
      <div className="card-peek-face" style={{ background: `linear-gradient(160deg, ${colors[0]}, ${colors[1]})` }}>
        <div className="card-peek-top">
          <span>{year}</span>
          {rookie ? <span className="card-peek-rc">RC</span> : null}
        </div>
        <div className="card-peek-ball">{card.sport ? sportIcon(card.sport) : "🃏"}</div>
        <div className="card-peek-name">{name}</div>
      </div>
    </div>
  );
}
