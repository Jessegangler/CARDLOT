// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory hub (flowchart page 7).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { InventoryAnalytics } from "./InventoryAnalytics";
import { InventoryDashboard } from "./dashboard/InventoryDashboard";
import { InventoryDatabase } from "./InventoryDatabase";
import { LotTracker } from "./LotTracker";
import { SalesTab } from "./SalesTab";
import { SaboSellerButton } from "./saboSeller/SaboSeller";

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
            display: "flex",
            flexDirection: "column",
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
          <SaboSellerButton />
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
          {v.tDash ? <InventoryDashboard v={v} /> : null}
          {v.tDb ? <InventoryDatabase v={v} /> : null}
          {/* BACKEND (inventory analytics, 7d): GET /analytics/inventory -> value by sport/lot/status, aging buckets, sell-through. */}
          {v.tAn ? <InventoryAnalytics v={v} /> : null}
          {/* BACKEND (lot tracker, 7e): table lots {name, date, cost, cards}. Payback % = sum(profit of sold cards in lot) / lot cost; curve = cumulative by week. */}
          {v.tLots ? <LotTracker v={v} /> : null}
          {v.tSales ? <SalesTab /> : null}
          {/* BACKEND (seller tools): listing helpers. eBay Custom Label must be the card serial (B2 A). */}
        </main>
      </div>
    </>
  );
}
