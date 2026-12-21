/** Year end (B8 B, C): sales tax by quarter, the partners' profit split, and the package for the accountant. */

import { useState } from "react";
import { booksApi } from "../api";
import { money, parseMoney, todayIso } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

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
        <SalesTaxCard year={year} isApprover={isApprover} />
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

function SalesTaxCard({ year, isApprover }: { year: number; isApprover: boolean }) {
  const [quarter, setQuarter] = useState(`Q${Math.floor(new Date().getMonth() / 3) + 1}`);
  const key = `${year}-${quarter}`;
  const figures = useLoad(() => booksApi.taxQuarter(key), key);
  const pay = useAction();
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayIso());
  const f = figures.data;
  const cents = parseMoney(amount);

  return (
    <Card title="Michigan sales tax" flow="B8 B">
      <div className="bkRow" style={{ margin: "8px 0" }}>
        {["Q1", "Q2", "Q3", "Q4"].map((q) => (
          <button key={q} className={q === quarter ? "acctTab acctTabOn" : "acctTab"} onClick={() => setQuarter(q)}>
            {q}
          </button>
        ))}
      </div>
      <LoadState loading={figures.loading} error={figures.error} empty={!f}>
        {f ? (
          <table className="bkTable">
            <tbody>
              <tr>
                <td>Michigan taxable sales</td>
                <td className="num">{money(f.michigan_taxable_cents)}</td>
              </tr>
              <tr>
                <td>Out-of-state sales</td>
                <td className="num">{money(f.out_of_state_cents)}</td>
              </tr>
              <tr>
                <td>Shipping left out</td>
                <td className="num">{money(f.shipping_left_out_cents)}</td>
              </tr>
              <tr>
                <td>Tax collected in the quarter</td>
                <td className="num">{money(f.tax_collected_cents)}</td>
              </tr>
              <tr>
                <td>
                  <b>Owed at quarter end</b>
                </td>
                <td className="num">
                  <b>{money(f.tax_owed_cents)}</b>
                </td>
              </tr>
            </tbody>
          </table>
        ) : null}
      </LoadState>
      {isApprover ? (
        <div className="bkRow" style={{ marginTop: "8px" }}>
          <input
            className="in"
            type="date"
            aria-label="Paid on"
            value={paidOn}
            onChange={(e) => setPaidOn(e.target.value)}
            style={{ width: "auto" }}
          />
          <input
            className="in"
            aria-label="Amount paid"
            placeholder="Amount paid"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            style={{ width: "110px" }}
          />
          <button
            className="btn2"
            disabled={pay.busy || cents === null || cents <= 0}
            onClick={() =>
              cents !== null &&
              pay.run(
                () => booksApi.payTax(key, paidOn, cents),
                () => {
                  setAmount("");
                  figures.reload();
                },
              )
            }
          >
            Record the payment
          </button>
        </div>
      ) : null}
      <ErrorNote text={pay.error} />
    </Card>
  );
}
