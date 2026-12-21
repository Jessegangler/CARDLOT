/**
 * Card details opens out of its row in the table and, on close, shrinks and flies back into it; the row then
 * glows gold for a moment so the eye lands on it. Uses the Web Animations API, so no state or timers in React.
 * With "reduce motion" turned on, it just closes.
 */

export interface Spot {
  top: number;
  left: number;
  width: number;
  height: number;
}

function reduceMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The move and scale that puts `box` exactly over `spot`. */
function towards(box: DOMRect, spot: Spot): string {
  const x = spot.left + spot.width / 2 - (box.left + box.width / 2);
  const y = spot.top + spot.height / 2 - (box.top + box.height / 2);
  return `translate(${x}px, ${y}px) scale(${spot.width / box.width}, ${spot.height / box.height})`;
}

const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export function growFrom(card: HTMLElement | null, overlay: HTMLElement | null, spot: Spot | null): void {
  if (!card || !spot || reduceMotion() || typeof card.animate !== "function") return;
  card.animate([{ transform: towards(card.getBoundingClientRect(), spot), opacity: 0.4 }, { transform: "none" }], {
    duration: 280,
    easing: EASE,
  });
  overlay?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
}

/** Flies the card back to its row, then calls `done` (which closes it). */
export function flyBack(card: HTMLElement | null, overlay: HTMLElement | null, spot: Spot | null, done: () => void) {
  if (!card || !spot || reduceMotion() || typeof card.animate !== "function") {
    done();
    return;
  }
  const flight = card.animate(
    [
      { transform: "none", opacity: 1 },
      { transform: towards(card.getBoundingClientRect(), spot), opacity: 0.2 },
    ],
    { duration: 320, easing: "cubic-bezier(0.5, 0, 0.75, 0)", fill: "forwards" },
  );
  overlay?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, fill: "forwards" });
  flight.onfinish = done;
}

/** The gold glow on the row the card landed back in. */
export function landOn(row: HTMLElement | null): void {
  if (!row || reduceMotion() || typeof row.animate !== "function") return;
  const glow = [{ backgroundColor: "#f7d774" }, { backgroundColor: "transparent" }];
  row.animate(glow, { duration: 900, easing: "ease-out" });
}
