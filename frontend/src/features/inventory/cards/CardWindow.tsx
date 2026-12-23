// Opens Card details for a click on any cardLink() in the app: out of the row that was clicked, and back into it.
// Rendered once, by AppView.

import { useCallback, useEffect, useState } from "react";
import { announceCardSaved } from "./cardLink";
import { CardDetails } from "./CardDetails";
import { landOn } from "./cardMotion";

/** What takes a click for itself, even inside a card's row. */
const OWN_CLICK = "a, button, input, select, textarea";

function linkAt(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const clicked = target.closest<HTMLElement>(`[data-open-card], ${OWN_CLICK}`);
  return clicked?.dataset.openCard ? clicked : null;
}

export function CardWindow() {
  const [opened, setOpened] = useState<{ cardId: number; row: HTMLElement } | null>(null);

  useEffect(() => {
    const openClicked = (event: MouseEvent) => {
      const row = linkAt(event.target);
      if (!row) return;
      // A name inside a checkbox's label opens the card instead of ticking the box.
      event.preventDefault();
      setOpened({ cardId: Number(row.dataset.openCard), row });
    };
    document.addEventListener("click", openClicked);
    return () => document.removeEventListener("click", openClicked);
  }, []);

  // The list may have loaded again since, without this row.
  const spotOf = useCallback(() => (opened?.row.isConnected ? opened.row.getBoundingClientRect() : null), [opened]);
  if (!opened) return null;
  const close = () => {
    landOn(opened.row);
    setOpened(null);
  };
  return <CardDetails cardId={opened.cardId} onClose={close} onSaved={announceCardSaved} spotOf={spotOf} />;
}
