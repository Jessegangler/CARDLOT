// Inventory database: a pinstriped banner with every entry screen's button, then the card table on the real server
// (cards/CardTable.tsx), whose search bar and box-divider tabs are the banner's lower half (inventoryDatabase.css).
// The view only renders; every value and handler comes from the view model (v).

import type { ReactNode } from "react";
import type { ViewProps } from "../../app/types";
import { CardTable } from "./cards/CardTable";
import "./inventoryDatabase.css";
import { ClearInventoryButton } from "./testing/ClearInventoryButton";

/** Line drawings on a 24 by 24 grid, one per button. */
const ICONS = {
  sell: "M4 4h8l8 8-8 8-8-8z M8.5 8.5h.01",
  trade: "M4 8h14l-4-4 M20 16H6l4 4",
  grading: "M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6L12 16.4 6.6 19.4l1.2-6L3.4 9.3l6-.7z",
  whatnot: "M3 6h12v12H3z M15 10.5l6-3.5v10l-6-3.5",
  show: "M3 10l2-6h14l2 6 M5 10v10h14V10 M3 10h18 M10 20v-6h4v6",
  cash: "M3 7h18v10H3z M12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5",
};

interface ToolProps {
  icon: keyof typeof ICONS;
  title: string;
  onClick: () => void;
  children: ReactNode;
}

function Tool({ icon, title, onClick, children }: ToolProps) {
  return (
    <button className={`inv-tool inv-tool-${icon}`} title={title} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
      {children}
    </button>
  );
}

export function InventoryDatabase({ v }: ViewProps) {
  return (
    <div className="inv-db">
      <div className="inv-deck">
        <div className="inv-deck-top">
          <h1 className="inv-deck-title" aria-label="Inventory database">
            Inventory
            <svg viewBox="0 0 220 16" aria-hidden="true">
              <path d="M4 5C60 14 150 14 216 2 170 18 70 19 4 5z" />
            </svg>
          </h1>
          <div className="inv-add">
            {v.hasDraft ? (
              <button className="inv-draft" onClick={v.openBulk}>
                {v.bulkCount} {v.bulkCount === 1 ? "card" : "cards"} waiting in a draft
              </button>
            ) : null}
            <button
              className="inv-add-one"
              onClick={v.openPurchase}
              title="Cards or a whole collection, paid by cash, Venmo, PayPal, Zelle or bank"
            >
              + Add new inventory
            </button>
            <button className="inv-add-bulk" onClick={v.openBulk} title="Many cards from one purchase">
              + Add bulk inventory
            </button>
          </div>
        </div>
        <div className="inv-tools">
          <Tool icon="sell" onClick={v.openSale} title="A DM or in-person sale, paid by cash, PayPal, Venmo or Zelle">
            Sell cards
          </Tool>
          <Tool icon="trade" onClick={v.openTrade} title="Our cards for theirs">
            Trade
          </Tool>
          <Tool icon="grading" onClick={v.openGrading} title="Send cards to a grader, or mark them back">
            Grading
          </Tool>
          <Tool
            icon="whatnot"
            onClick={() => v.openInventory("whatnot")}
            title="Plan a Whatnot stream, run it, and save how it went"
          >
            Whatnot show
          </Tool>
          <Tool icon="show" onClick={v.openShowMode} title="Sell and buy at a card show">
            Show mode
          </Tool>
          <Tool icon="cash" onClick={v.openShowCash} title="Take cash out for a show, count it, and put it back">
            Show cash
          </Tool>
        </div>
      </div>
      <CardTable
        key={v.cardsSearch?.at ?? "cards"}
        cardsAdded={v.cardsAdded}
        onImported={v.inventoryChanged}
        initialSearch={v.cardsSearch?.text ?? ""}
      />
      {/* For testing only: remove before go-live (issue 92). */}
      <div className="inv-testing">
        <ClearInventoryButton onCleared={v.inventoryChanged} />
      </div>
    </div>
  );
}
