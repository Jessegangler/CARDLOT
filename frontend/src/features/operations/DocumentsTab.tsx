// Documents: the company's papers (#151), and the buttons for an expense and for partner money.

import type { ViewProps } from "../../app/types";
import { CompanyPapers } from "./documents/CompanyPapers";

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
      <CompanyPapers canChange={v.role !== "accountant"} />
    </div>
  );
}
