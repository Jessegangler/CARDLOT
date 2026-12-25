// Lot tracker: each lot's money back against its cost (7e). The table is shared with Performance.
// Clicking a lot highlights it, and clicking it again takes the highlight off. The buttons work on the highlighted lots.

import { uses } from "../../lib/features";
import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { can } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { LotTable } from "../performance/LotTable";
import { loadLots } from "../performance/performanceApi";
import { LotChanges } from "./lots/LotChanges";
import { loadLotChanges } from "./lots/lotChangesApi";
import { JoinLotsForm, RenameLotForm } from "./lots/LotNameForms";
import { SplitLotForm } from "./lots/SplitLotForm";
import { LotCardsPanel } from "./lots/LotCardsPanel";
import { MIN_TO_COMPARE, pickedLots, toggled } from "./lots/lotCardsLogic";
import "./lots/lots.css";
import { LotCostForm } from "./lowValue/LotCostForm";
import { loadLowValueCards } from "./lowValue/lowValueApi";
import { PullCardModal } from "./lowValue/PullCardModal";

export function LotTracker({ v }: ViewProps) {
  const loaded = useLoad(loadLots);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<"cards" | "compare" | "cost" | "pull" | "split" | "rename" | "join" | null>(null);
  const pile = useLoad(loadLowValueCards);
  const changes = useLoad(loadLotChanges);
  const lots = pickedLots(loaded.data ?? [], picked);
  const pick = (next: string[]) => {
    setPicked(next);
    if (next.length === 0) setOpen(null);
  };
  const toggle = (lot: string) => pick(toggled(picked, lot));

  const saved = (message: string) => {
    setOpen(null);
    loaded.reload();
    pile.reload();
    changes.reload();
    v.inventoryChanged(message);
  };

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
            hidden={!can("buy") || !uses("low_value")}
            className="btn2"
            disabled={lots.length !== 1}
            title="For a lot whose cards are not all logged: the rest are low-value cards"
            onClick={() => setOpen("cost")}
          >
            What did you pay for it?
          </button>
          {lots.length === 1 && lots[0].low_value_cost_cents ? (
            <button
              className="btn2"
              hidden={!can("edit_cards")}
              disabled={!pile.data?.cards}
              onClick={() => setOpen("pull")}
            >
              Pull a card out
            </button>
          ) : null}
          {lots.length === 1 ? (
            <>
              <button className="btn2" hidden={!can("bulk_change")} onClick={() => setOpen("split")}>
                Split it
              </button>
              <button className="btn2" hidden={!can("bulk_change")} onClick={() => setOpen("rename")}>
                Rename it
              </button>
            </>
          ) : null}
          {lots.length === 2 ? (
            <button className="btn2" hidden={!can("bulk_change")} onClick={() => setOpen("join")}>
              Join them into one
            </button>
          ) : null}
          <button
            className="btn2"
            disabled={lots.length < MIN_TO_COMPARE}
            title={lots.length < MIN_TO_COMPARE ? "Highlight two or more lots to compare them" : undefined}
            onClick={() => setOpen("compare")}
          >
            Compare lots
          </button>
          {lots.length > 0 ? (
            <button className="btn2" onClick={() => pick([])}>
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
      {open === "cost" && lots.length === 1 ? (
        <LotCostForm key={lots[0].lot} lots={lots} onSaved={saved} onClose={() => setOpen(null)} />
      ) : null}
      {open === "pull" && lots.length === 1 && pile.data ? (
        <PullCardModal
          pool={pile.data}
          lots={lots}
          startLot={lots[0].lot}
          canPost={v.canPost}
          onSaved={saved}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === "split" && lots.length === 1 ? (
        <SplitLotForm
          key={lots[0].lot}
          lot={lots[0]}
          lots={loaded.data ?? []}
          onSaved={saved}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === "rename" && lots.length === 1 ? (
        <RenameLotForm
          key={lots[0].lot}
          lot={lots[0]}
          lots={loaded.data ?? []}
          onSaved={saved}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === "join" && lots.length === 2 ? (
        <JoinLotsForm key={picked.join()} lots={[lots[0], lots[1]]} onSaved={saved} onClose={() => setOpen(null)} />
      ) : null}
      <LotTable loaded={loaded} openBooks={v.openBooks} picking={{ picked, toggle }} />
      <LotChanges loaded={changes} onUndone={saved} />
      {(open === "cards" || open === "compare") && lots.length > 0 ? (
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
