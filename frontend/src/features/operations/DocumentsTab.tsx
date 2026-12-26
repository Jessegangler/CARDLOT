// Documents: the company's papers (#151), and the buttons for an expense and for partner money.

import { OwnerWord } from "../../lib/owners";
import type { ViewProps } from "../../app/types";
import { can } from "../../lib/whoIsIn";
import { expenseForRenewal } from "./expense/expenseLogic";
import { CompanyPapers } from "./documents/CompanyPapers";

interface DocumentsTabProps extends ViewProps {
  startSearch: string;
  changed: () => void;
}

export function DocumentsTab({ v, startSearch, changed }: DocumentsTabProps) {
  return (
    <div className="card" style={{ display: "grid", gap: "14px" }}>
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ flex: "1" }}>Documents</b>
        <button className="btn2" hidden={!can("log_own")} onClick={v.openExpense}>
          + New expense
        </button>
        <button className="btn2" onClick={v.openPartnerMoney}>
          {OwnerWord()} money
        </button>
      </div>
      <CompanyPapers
        canChange={can("documents")}
        startSearch={startSearch}
        changed={changed}
        expensesSaved={v.expensesSaved}
        logExpense={can("log_own") ? (document) => v.openExpenseFor(expenseForRenewal(document)) : undefined}
      />
    </div>
  );
}
