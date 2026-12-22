// Documents: where the company's papers will be kept. Expenses, with their receipts, and partner money already work.

import type { ViewProps } from "../../app/types";
import { NotConnected } from "../../lib/NotConnected";

export function DocumentsTab({ v }: ViewProps) {
  return (
    <div className="card" style={{ display: "grid", gap: "14px" }}>
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ flex: "1" }}>Documents</b>
        <button className="btn2" onClick={v.openExpense}>
          + New expense
        </button>
        <button className="btn2" onClick={v.openPartnerMoney}>
          Partner money
        </button>
      </div>
      <NotConnected
        what="Company papers, such as formation, tax, bank and insurance files, will be uploaded, searched and opened here."
        connection="our own database and private file storage"
      />
    </div>
  );
}
