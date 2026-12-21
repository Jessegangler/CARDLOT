/** Year end (B8 C): the partners' profit split and the package for the accountant. Sales tax has its own screen. */

import { useState } from "react";
import { booksApi } from "../api";
import { money } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote } from "../ui";
import { useAction } from "../useLoad";

export function YearEndScreen({ isApprover }: ScreenProps) {
  const [year, setYear] = useState(new Date().getFullYear());
  const yearAction = useAction();
  const [splitDone, setSplitDone] = useState("");

  return (
    <>
      <div className="bkRow">
        <label className="bkRow">
          Year
          <input
            className="in"
            type="number"
            aria-label="Year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            style={{ width: "90px" }}
          />
        </label>
      </div>
      <div className="bkGrid">
        <Card title="Year-end package" flow="B8 C">
          <p className="bkMuted">
            One zip for the accountant: P&amp;L, balance sheet, trial balance, general ledger, cost of goods by card,
            unsold inventory on Dec 31, sales tax by quarter, and the files behind them.
          </p>
          <button
            className="btn"
            disabled={yearAction.busy}
            onClick={() => yearAction.run(() => booksApi.downloadYearEnd(year))}
          >
            Download the {year} package
          </button>
        </Card>
        <Card title="Profit split" flow="B10 F case 8">
          <p className="bkMuted">
            Books the year's profit or loss in equal thirds to the partners' capital accounts and closes each partner's
            draws into capital, dated Dec 31. Run it once, after December is locked.
          </p>
          {isApprover ? (
            <button
              className="btn"
              disabled={yearAction.busy}
              onClick={() =>
                yearAction.run(async () => {
                  const entry = await booksApi.profitSplit(year);
                  setSplitDone(`Booked as entry #${entry.id}: ${money(entry.total_cents)}.`);
                })
              }
            >
              Split the {year} profit
            </button>
          ) : (
            <div className="bkMuted">Jesse runs the split.</div>
          )}
          {splitDone ? <div className="bkOk">{splitDone}</div> : null}
        </Card>
      </div>
      <ErrorNote text={yearAction.error} />
    </>
  );
}
