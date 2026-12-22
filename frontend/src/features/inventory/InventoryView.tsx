// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory hub (flowchart page 7).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { InventoryAnalytics } from "./analytics/InventoryAnalytics";
import { InventoryDashboard } from "./dashboard/InventoryDashboard";
import { InventoryDatabase } from "./InventoryDatabase";
import { ConsignmentTab } from "./consignment/ConsignmentTab";
import { GradingTab } from "./grading/GradingTab";
import { LotTracker } from "./LotTracker";
import { LowValueTab } from "./lowValue/LowValueTab";
import { ReturnsTab } from "./returns/ReturnsTab";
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
          {v.tAn ? <InventoryAnalytics v={v} /> : null}
          {v.tLots ? <LotTracker v={v} /> : null}
          {v.tGrading ? <GradingTab v={v} /> : null}
          {v.tConsignment ? <ConsignmentTab v={v} /> : null}
          {v.tLow ? <LowValueTab v={v} /> : null}
          {v.tSales ? <SalesTab openBooks={v.openBooks} /> : null}
          {v.tReturns ? <ReturnsTab v={v} /> : null}
          {/* BACKEND (seller tools): listing helpers. eBay Custom Label must be the card serial (B2 A). */}
        </main>
      </div>
    </>
  );
}
