/** Sales tax (B8 B, #431): the figures of each state and filing period, and recording the payment to the state. */

import { useState } from "react";
import { loadSalesTax, type FilingPeriod } from "../../settings/salesTaxApi";
import { NotAdvice } from "../../papers/NotAdvice";
import { booksApi } from "../api";
import { money, parseMoney, todayIso } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));
/** The parts of a year to pick from. A business that files once a year has none to pick. */
const PARTS: Record<FilingPeriod, string[]> = { month: MONTHS, quarter: QUARTERS, year: [] };

function partNow(files: FilingPeriod): string {
  const month = new Date().getMonth();
  return files === "quarter" ? QUARTERS[Math.floor(month / 3)] : files === "month" ? MONTHS[month] : "";
}

const monthName = (part: string) => new Date(2000, Number(part) - 1, 1).toLocaleDateString("en-US", { month: "short" });

export function SalesTaxScreen({ isApprover }: ScreenProps) {
  const [year, setYear] = useState(new Date().getFullYear());
  const settings = useLoad(loadSalesTax);
  const states = settings.data?.states ?? [];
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
      <LoadState loading={settings.loading} error={settings.error} empty={false}>
        <div className="bkGrid">
          {states.map(({ state, files }) => (
            <SalesTaxCard key={state} state={state} files={files} year={year} isApprover={isApprover} />
          ))}
        </div>
        {settings.data && states.length === 0 ? (
          <Card title="Nothing to file">
            <p>This business collects no sales tax. If that changes, add the state in Settings, under My business.</p>
          </Card>
        ) : null}
      </LoadState>
      <NotAdvice />
    </>
  );
}

function SalesTaxCard(props: { state: string; files: FilingPeriod; year: number; isApprover: boolean }) {
  const { state, files, year, isApprover } = props;
  const [part, setPart] = useState(() => partNow(files));
  const period = part ? `${year}-${part}` : String(year);
  const figures = useLoad(() => booksApi.salesTaxReturn(state, period), `${state} ${period}`);
  const pay = useAction();
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayIso());
  const f = figures.data;
  const cents = parseMoney(amount);

  return (
    <Card title={`${state} sales tax`} flow="B8 B">
      <div className="bkRow" style={{ margin: "8px 0", flexWrap: "wrap" }}>
        {PARTS[files].map((each) => (
          <button key={each} className={each === part ? "acctTab acctTabOn" : "acctTab"} onClick={() => setPart(each)}>
            {files === "month" ? monthName(each) : each}
          </button>
        ))}
      </div>
      <LoadState loading={figures.loading} error={figures.error} empty={!f}>
        {f ? (
          <table className="bkTable">
            <tbody>
              <tr>
                <td>Taxable sales</td>
                <td className="num">{money(f.taxable_cents)}</td>
              </tr>
              <tr>
                <td>Sales this state doesn't tax</td>
                <td className="num">{money(f.other_states_cents)}</td>
              </tr>
              <tr>
                <td>Shipping left out</td>
                <td className="num">{money(f.shipping_left_out_cents)}</td>
              </tr>
              <tr>
                <td>Tax collected in the {files}</td>
                <td className="num">{money(f.tax_collected_cents)}</td>
              </tr>
              <tr>
                <td>
                  <b>Owed at the end of the {files}</b>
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
                () => booksApi.payTax(state, period, paidOn, cents),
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
