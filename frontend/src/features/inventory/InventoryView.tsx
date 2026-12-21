// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory hub (flowchart page 7).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { InventoryAnalytics } from "./InventoryAnalytics";
import { InventoryDashboard } from "./InventoryDashboard";
import { InventoryDatabase } from "./InventoryDatabase";
import { LotTracker } from "./LotTracker";
import { SalesTab } from "./SalesTab";

export function InventoryView({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", flex: "1" }}>
        <aside
          style={{
            flex: "1 1 220px",
            maxWidth: "260px",
            background: "var(--card)",
            borderRight: "1px solid var(--line)",
            padding: "18px 12px",
            boxSizing: "border-box",
          }}
        >
          <div className="lbl" style={{ padding: "0 14px 10px" }}>
            Inventory hub
          </div>
          {(v.side ?? []).map((s: Item, sIndex: number) => (
            <Fragment key={sIndex}>
              <button className={s.cls} onClick={s.go}>
                {s.label}
              </button>
            </Fragment>
          ))}
        </aside>
        <main
          style={{
            flex: "999 1 560px",
            minWidth: "0",
            padding: "24px",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          }}
        >
          {/* BACKEND (inventory dashboard): GET /inventory/summary -> counts by status, value at cost (must equal 1290), aging, needs-review count from the importer (7b). */}
          {v.tDash ? <InventoryDashboard v={v} /> : null}
          {/* BACKEND (database table): GET /cards?q&status&sort&page. Hover preview = cards.photo_front (landscape flag rotates). Row click = GET /cards/:serial. */}
          {v.tDb ? <InventoryDatabase v={v} /> : null}
          {/* BACKEND (inventory analytics, 7d): GET /analytics/inventory -> value by sport/lot/status, aging buckets, sell-through. */}
          {v.tAn ? <InventoryAnalytics v={v} /> : null}
          {/* BACKEND (lot tracker, 7e): table lots {name, date, cost, cards}. Payback % = sum(profit of sold cards in lot) / lot cost; curve = cumulative by week. */}
          {v.tLots ? <LotTracker v={v} /> : null}
          {/* BACKEND (sales tab): GET /sales?from&to&channel joined to cards and payouts (Bookkeeping B2/B3). */}
          {v.tSales ? <SalesTab v={v} /> : null}
          {/* BACKEND (seller tools): listing helpers. eBay Custom Label must be the card serial (B2 A). */}
        </main>
      </div>
    </>
  );
}
