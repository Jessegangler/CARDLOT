// The little card picture that follows the mouse while hovering a card in a list (the card table, Recent sales),
// and keeps up with the list as it scrolls under a mouse that isn't moving.
// No photos yet, so it draws the card from its title: year, rookie tag, sport ball and name.
// BACKEND (issue #49): once cards have a front photo, show it here instead of the drawn card.

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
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

/** Marks a row as showing this card's picture. Spread it on the row, and render one <CardPeek /> on the screen. */
export function peekRow(card: PeekCard) {
  return { "data-peek-title": card.title, "data-peek-sport": card.sport ?? "" };
}

function cardAt(element: Element | null): PeekCard | null {
  const row = element?.closest<HTMLElement>("[data-peek-title]");
  return row ? { title: row.dataset.peekTitle ?? "", sport: row.dataset.peekSport } : null;
}

/**
 * The floating picture for whichever peekRow the mouse is over. Browsers hold back mouse events until a scroll
 * ends, so on every scroll step it looks up the row under the mouse itself. It keeps its own state so that
 * following the mouse redraws only the picture, not the whole list.
 */
export function CardPeek() {
  const [peek, setPeek] = useState<{ card: PeekCard; x: number; y: number } | null>(null);

  useEffect(() => {
    let mouse: { x: number; y: number } | null = null;
    const showCardAt = (element: Element | null) => {
      const card = cardAt(element);
      setPeek(card && mouse ? { card, ...mouse } : null);
    };
    const onPointerMove = (e: PointerEvent) => {
      // A finger has no hover: without this, a tap would leave the picture up while the list scrolls.
      mouse = e.pointerType === "touch" ? null : { x: e.clientX, y: e.clientY };
      showCardAt(e.target instanceof Element ? e.target : null);
    };
    const onScroll = () => {
      if (!mouse) return;
      const under = document.elementFromPoint(mouse.x, mouse.y);
      // flushSync: otherwise React draws the new picture a frame after the list has moved.
      flushSync(() => showCardAt(under));
    };
    const onPointerLeave = () => {
      mouse = null;
      setPeek(null);
    };
    const page = document.documentElement;
    window.addEventListener("pointermove", onPointerMove);
    // Scroll events don't bubble; capture also catches a list that scrolls inside the page.
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    page.addEventListener("pointerleave", onPointerLeave);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("scroll", onScroll, { capture: true });
      page.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return peek ? <CardPicture card={peek.card} x={peek.x} y={peek.y} /> : null;
}

function CardPicture({ card, x, y }: { card: PeekCard; x: number; y: number }) {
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
