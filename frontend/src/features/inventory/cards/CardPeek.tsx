// The little card picture that follows the mouse while hovering a card in any list, and keeps up with the list as it
// scrolls under a mouse that isn't moving. Rendered once, by AppView; a list marks its rows with cardLink or peekRow.
// No photos yet, so it draws the card from its title: year, rookie tag, sport ball and name.
// BACKEND (issue #49): once cards have a front photo, show it here instead of the drawn card.

import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useLoad } from "../../bookkeeping/useLoad";
import "../inventory.css";
import { sportIcon } from "./cardEditLogic";
import { findCard } from "./cardsApi";

export interface PeekCard {
  title: string;
  /** Left out when the list doesn't know it: with a cardId, the picture looks it up. */
  sport?: string;
  /** Its id or serial. */
  cardId?: number | string;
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

/** Marks a row as showing this card's picture. For a row that opens its card some other way; else use cardLink. */
export function peekRow(card: PeekCard) {
  return { "data-peek-title": card.title, "data-peek-sport": card.sport, "data-peek-card": card.cardId };
}

function cardAt(element: Element | null): PeekCard | null {
  const row = element?.closest<HTMLElement>("[data-peek-title]");
  if (!row) return null;
  const { peekTitle, peekSport, peekCard } = row.dataset;
  return { title: peekTitle ?? "", sport: peekSport, cardId: peekCard };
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
    // A click can open a window over the list; the next mouse move shows the picture again if the row is still there.
    const onClick = () => setPeek(null);
    const page = document.documentElement;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("click", onClick);
    // Scroll events don't bubble; capture also catches a list that scrolls inside the page.
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    page.addEventListener("pointerleave", onPointerLeave);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("click", onClick);
      window.removeEventListener("scroll", onScroll, { capture: true });
      page.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return peek ? <CardPicture card={peek.card} x={peek.x} y={peek.y} /> : null;
}

/** Sports looked up so far, by card, so going back over a list asks the server nothing. */
const foundSports = new Map<string, string>();

/** A card was changed, and its sport may be a different one now. */
export function forgetSports(): void {
  foundSports.clear();
}

async function sportOf({ sport, cardId }: PeekCard): Promise<string> {
  if (sport !== undefined || cardId === undefined) return sport ?? "";
  const known = foundSports.get(String(cardId));
  if (known !== undefined) return known;
  const found = (await findCard(cardId)).sport;
  foundSports.set(String(cardId), found);
  return found;
}

function CardPicture({ card, x, y }: { card: PeekCard; x: number; y: number }) {
  const { year, rookie, name } = readTitle(card.title);
  const lookedUp = useLoad(() => sportOf(card), `${card.cardId} ${card.sport}`);
  const sport = card.sport ?? (lookedUp.loading ? "" : (lookedUp.data ?? ""));
  // The browser's top layer, so the picture is also above a list that opens there (suggest/SuggestBox.tsx).
  const onTop = useCallback((picture: HTMLDivElement | null) => picture?.showPopover?.(), []);
  const colors = COLORS[sport] ?? ["#39415a", "#111827"];
  // Keep it on screen: to the right of the mouse, or to the left near the right edge.
  const left = x + 190 > window.innerWidth ? x - 176 : x + 18;
  const top = Math.min(y + 12, window.innerHeight - 230);
  return (
    <div className="card-peek" popover="manual" ref={onTop} style={{ left, top }} aria-hidden="true">
      <div className="card-peek-face" style={{ background: `linear-gradient(160deg, ${colors[0]}, ${colors[1]})` }}>
        <div className="card-peek-top">
          <span>{year}</span>
          {rookie ? <span className="card-peek-rc">RC</span> : null}
        </div>
        <div className="card-peek-ball">{sport ? sportIcon(sport) : "🃏"}</div>
        <div className="card-peek-name">{name}</div>
      </div>
    </div>
  );
}
