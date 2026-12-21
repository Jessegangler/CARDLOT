// Lot tracker: each lot's money back against its cost (7e). The table is shared with Performance.
// Clicking a lot highlights it, and clicking it again takes the highlight off. The buttons work on the highlighted lots.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { useLoad } from "../bookkeeping/useLoad";
import { LotTable } from "../performance/LotTable";
import { loadLots } from "../performance/performanceApi";
import { LotCardsPanel } from "./lots/LotCardsPanel";
import { MIN_TO_COMPARE, pickedLots, toggled } from "./lots/lotCardsLogic";
import "./lots/lots.css";

export function LotTracker({ v }: ViewProps) {
  const loaded = useLoad(loadLots);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<"cards" | "compare" | null>(null);
  const lots = pickedLots(loaded.data ?? [], picked);
  const pick = (next: string[]) => {
    setPicked(next);
    if (next.length === 0) setOpen(null);
  };
  const toggle = (lot: string) => pick(toggled(picked, lot));

  return (
    <>
      <h1 className="h2">Lot tracker</h1>
      {loaded.data?.length ? (
        <div className="card lot-actions">
          <div className="lot-actions-picked">
            {lots.length === 0 ? "Click a lot in the list to highlight it. Click it again to take it off." : null}
            {lots.map(({ lot }) => (
              <button
                key={lot}
                className="chip lot-picked-chip"
                onClick={() => toggle(lot)}
                aria-label={`Take off ${lot}`}
              >
                {lot} ✕
              </button>
            ))}
          </div>
          <button className="btn2" disabled={lots.length === 0} onClick={() => setOpen("cards")}>
            Open these cards
          </button>
          <button
            className="btn2"
            disabled={lots.length < MIN_TO_COMPARE}
            title={lots.length < MIN_TO_COMPARE ? "Highlight two or more lots to compare them" : undefined}
            onClick={() => setOpen("compare")}
          >
            Compare lots
          </button>
          {/* BACKEND (lot tracker, 7e): what merge, split and rename should do is not decided yet. */}
          <button className="btn2" disabled title="Not built yet">
            Merge / split / rename
          </button>
          {lots.length > 0 ? (
            <button className="btn2" onClick={() => pick([])}>
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
      <LotTable loaded={loaded} openBooks={v.openBooks} picking={{ picked, toggle }} />
      {open !== null && lots.length > 0 ? (
        <LotCardsPanel
          lots={lots}
          compare={open === "compare"}
          onClose={() => setOpen(null)}
          onCardSaved={loaded.reload}
        />
      ) : null}
    </>
  );
}
