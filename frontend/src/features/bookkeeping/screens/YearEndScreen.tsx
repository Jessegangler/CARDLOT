/**
 * Tax time (B8 C), the last step after December's close: the one-click package for the accountant, each partner's
 * third of the profit (for the 1065 and K-1s), eBay and Whatnot income to check against their 1099-Ks, and the
 * profit split. Sales tax has its own screen.
 */

import { useState } from "react";
import { booksApi } from "../api";
import { money } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

const PLATFORM_LABELS: Record<string, string> = { ebay: "eBay", whatnot: "Whatnot" };

/** "jesse" → "Jesse". */
function partnerName(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function YearEndScreen({ isApprover }: ScreenProps) {
  const [year, setYear] = useState(new Date().getFullYear());
  const summary = useLoad(() => booksApi.yearEndSummary(year), String(year));
  const download = useAction();
  const yearAction = useAction();
  const [splitDone, setSplitDone] = useState("");
  const s = summary.data;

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
        <Card title="Package for the accountant" flow="B8 C">
          <p className="bkMuted">
            One zip that opens with a one-page cover sheet of key totals and what each file is for, then the P&amp;L,
            balance sheet, trial balance, general ledger, cost of goods by card, refunds and returns, unsold inventory,
            sales tax by quarter, partner shares, platform sales, receipts and the original statements. Every table is a
            CSV that opens in Excel.
          </p>
          <button
            className="btn"
            disabled={download.busy}
            onClick={() => download.run(() => booksApi.downloadYearEnd(year))}
          >
            Download the {year} package
          </button>
          <ErrorNote text={download.error} />
        </Card>
        <Card title="Each partner's share" flow="B8 C">
          <LoadState {...summary}>
            {s ? (
              <table className="bkTable">
                <tbody>
                  <tr>
                    <td>Net profit for {year}</td>
                    <td className="num">{money(s.net_profit_cents)}</td>
                  </tr>
                  {Object.entries(s.partner_shares).map(([partner, cents]) => (
                    <tr key={partner}>
                      <td>{partnerName(partner)}'s third</td>
                      <td className="num">{money(cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </LoadState>
        </Card>
        <Card title="Platform sales for the 1099-Ks" flow="B8 C">
          <LoadState {...summary}>
            {s ? (
              <table className="bkTable">
                <tbody>
                  {Object.entries(s.platform_sales).map(([channel, cents]) => (
                    <tr key={channel}>
                      <td>{PLATFORM_LABELS[channel] ?? channel}</td>
                      <td className="num">{money(cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </LoadState>
          <p className="bkMuted">
            Income in the books. A 1099-K shows gross sales before fees and refunds, so expect it to be higher.
          </p>
        </Card>
        <Card title="Profit split" flow="B10 F case 8">
          <p className="bkMuted">
            Books the year's profit or loss in equal thirds to the partners' capital accounts and closes each partner's
            draws into capital, dated Dec 31. Run it once, when all of December is booked and before you lock December.
          </p>
          {isApprover ? (
            <button
              className="btn"
              disabled={yearAction.busy}
              onClick={() =>
                yearAction.run(async () => {
                  const entry = await booksApi.profitSplit(year);
                  setSplitDone(`Booked as entry #${entry.id}: ${money(entry.total_cents)}.`);
                }, summary.reload)
              }
            >
              Split the {year} profit
            </button>
          ) : (
            <div className="bkMuted">The approver runs the split.</div>
          )}
          {splitDone ? <div className="bkOk">{splitDone}</div> : null}
          <ErrorNote text={yearAction.error} />
        </Card>
      </div>
    </>
  );
}
