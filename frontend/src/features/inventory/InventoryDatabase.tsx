// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory database: the entry screens' buttons, then the card table on the real server (cards/CardTable.tsx).
// The view only renders; every value and handler comes from the view model (v).

import type { ViewProps } from "../../app/types";
import { CardTable } from "./cards/CardTable";

export function InventoryDatabase({ v }: ViewProps) {
  return (
    <>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <h1 className="h2">Inventory database</h1>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          {v.hasDraft ? (
            <>
              <button
                onClick={v.openBulk}
                style={{
                  border: "2px dashed #c9a227",
                  background: "#fff8db",
                  color: "#6b5200",
                  borderRadius: "8px",
                  padding: "8px 12px",
                  font: "700 13px Inter",
                  cursor: "pointer",
                  minHeight: "44px",
                }}
              >
                {"📦 Draft batch: "}
                {v.bulkCount}
                {" cards waiting"}
              </button>
            </>
          ) : null}
          <button className="btn2">Export CSV</button>
          <button
            className="btn2"
            onClick={v.openBulk}
            style={{ border: "2px solid #d7263d", color: "#d7263d", fontWeight: "700" }}
          >
            + Add bulk inventory
          </button>
          <button
            className="btn2"
            onClick={v.openPurchase}
            title="Cards or a whole collection, paid by cash, Venmo, PayPal, Zelle or bank"
          >
            + Buy cards
          </button>
          <button
            className="btn2"
            onClick={v.openSale}
            title="A DM or in-person sale, paid by cash, PayPal, Venmo or Zelle"
          >
            + Sell cards
          </button>
          <button className="btn2" onClick={v.openTrade}>
            Trade
          </button>
          <button className="btn2" onClick={v.openGrading}>
            Grading
          </button>
          <button className="btn2" onClick={v.openShowMode}>
            Show mode
          </button>
          <button className="btn2" onClick={v.openWhatnot}>
            Whatnot show
          </button>
          <button className="btn2" onClick={v.openShowCash}>
            Show cash
          </button>
          <button className="btn" onClick={v.openAdd}>
            + Add new inventory
          </button>
        </div>
      </div>
      <CardTable />
    </>
  );
}
