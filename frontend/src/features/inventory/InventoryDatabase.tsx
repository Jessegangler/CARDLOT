// Inventory database: a pinstriped banner with every entry screen's button, then the card table on the real server
// (cards/CardTable.tsx), whose search bar and box-divider tabs are the banner's lower half (inventoryDatabase.css).
// The view only renders; every value and handler comes from the view model (v).

import { uses } from "../../lib/features";
import type { ReactNode } from "react";
import type { ViewProps } from "../../app/types";
import { can, type Permission } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { CardTable } from "./cards/CardTable";
import { loadWaiting } from "./sale/saleApi";
import "./inventoryDatabase.css";

/** Line drawings on a 24 by 24 grid, one per button. */
const ICONS = {
  sell: "M4 4h8l8 8-8 8-8-8z M8.5 8.5h.01",
  trade: "M4 8h14l-4-4 M20 16H6l4 4",
  grading: "M12 3l2.6 5.6 6 .7-4.4 4.1 1.2 6L12 16.4 6.6 19.4l1.2-6L3.4 9.3l6-.7z",
};

interface ToolProps {
  icon: keyof typeof ICONS;
  /** Always in view under the name, so it reads on a tablet too, where nothing hovers (#272). */
  hint: string;
  needs: Permission;
  onClick: () => void;
  children: ReactNode;
}

function Tool({ icon, hint, needs, onClick, children }: ToolProps) {
  return (
    <button className={`inv-tool inv-tool-${icon}`} hidden={!can(needs)} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
      <span className="inv-tool-words">
        <span className="inv-tool-name">{children}</span>
        <span className="inv-tool-hint">{hint}</span>
      </span>
    </button>
  );
}

export function InventoryDatabase({ v }: ViewProps) {
  // Counted again when the window closes, as a sale may have been saved, paid or cancelled in it.
  const waiting = useLoad(loadWaiting, `${v.showSale} ${v.cardsAdded}`).data?.length ?? 0;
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
            {v.hasDraft && can("buy") ? (
              <button className="inv-draft" onClick={v.openBulk}>
                {v.bulkCount} {v.bulkCount === 1 ? "card" : "cards"} waiting in a draft
              </button>
            ) : null}
            <button
              hidden={!can("buy")}
              className="inv-add-one"
              onClick={v.openPurchase}
              title="Cards or a whole collection, paid by cash, Venmo, PayPal, Zelle or bank"
            >
              + Add new inventory
            </button>
            <button
              className="inv-add-bulk"
              hidden={!can("buy")}
              onClick={v.openBulk}
              title="Many cards from one purchase"
            >
              + Add bulk inventory
            </button>
            {can("import_cards") ? (
              <button className="inv-add-bulk" onClick={v.openSpreadsheet} title="Your cards from Excel or a CSV file">
                Bring in a spreadsheet
              </button>
            ) : null}
          </div>
        </div>
        <div className="inv-tools">
          {!uses("direct") && !waiting ? null : can("sell") ? (
            <Tool icon="sell" needs="sell" onClick={v.openSale} hint="A DM sale, or one person outside a show">
              Sell to a buyer{waiting ? ` · ${waiting} waiting for payment` : ""}
            </Tool>
          ) : (
            <Tool icon="sell" needs="see_cards" onClick={v.openSale} hint="Who still has to pay, and fees to come">
              Unpaid sales{waiting ? ` · ${waiting} waiting for payment` : ""}
            </Tool>
          )}
          {uses("trades") ? (
            <Tool icon="trade" needs="buy" onClick={v.openTrade} hint="Our cards for theirs">
              Trade cards
            </Tool>
          ) : null}
          {uses("grading") ? (
            <Tool icon="grading" needs="buy" onClick={v.openGrading} hint="Send cards out, mark them back">
              Grading
            </Tool>
          ) : null}
        </div>
      </div>
      <CardTable
        key={v.cardsSearch?.at ?? "cards"}
        cardsAdded={v.cardsAdded}
        onImported={v.inventoryChanged}
        initialSearch={v.cardsSearch?.text ?? ""}
        initialOnly={v.cardsSearch?.only ?? null}
        canPost={v.canPost}
        openLowValue={uses("low_value") ? () => v.openInventory("low") : undefined}
        onSell={uses("direct") && can("sell") ? v.openSale : undefined}
      />
    </div>
  );
}
