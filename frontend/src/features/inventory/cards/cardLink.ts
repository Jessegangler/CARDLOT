// Jaren's rule for every list of cards in CARDLOT: the card's picture follows the mouse, and a click opens the card.
// Spread cardLink(card) on the row, or on the card's name where the row itself does something else (ticks a box, say).
// The app shows one CardPeek and one CardWindow, so a list needs nothing more.

import { useEffect, useRef } from "react";
import { forgetSports, peekRow } from "./CardPeek";

interface LinkedCard {
  /** Its id, or its serial where the list only has that. */
  id: number | string;
  title: string;
  /** Leave it out when the list doesn't know the sport: the picture looks it up. "" is a card without one. */
  sport?: string;
}

/** Shows the card's picture under the mouse and opens Card details on a click. */
export function cardLink(card: LinkedCard) {
  return { ...peekRow({ title: card.title, sport: card.sport, cardId: card.id }), "data-open-card": card.id };
}

/** The same where a buyer may see the screen: only the picture, as Card details shows what we paid. */
export function cardLinkAtShow(card: LinkedCard, hideCosts: boolean) {
  return hideCosts ? peekRow({ title: card.title, sport: card.sport, cardId: card.id }) : cardLink(card);
}

const savedListeners = new Set<() => void>();

/** Tells every list on screen that a card was changed in the card window. */
export function announceCardSaved(): void {
  forgetSports();
  savedListeners.forEach((listener) => listener());
}

/** Runs `reload` when a card was changed in the card window, so the list doesn't show its old title or sport. */
export function useCardSaved(reload: () => void): void {
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  }, [reload]);
  useEffect(() => {
    const listener = () => latest.current();
    savedListeners.add(listener);
    return () => {
      savedListeners.delete(listener);
    };
  }, []);
}
