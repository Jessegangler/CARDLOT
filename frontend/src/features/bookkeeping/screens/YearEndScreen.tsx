/**
 * Tax time (B8 C), the last step after the business year's last close: the one-click package for the accountant, each partner's
 * share of the profit (for the 1065 and K-1s), eBay and Whatnot income to check against their 1099-Ks, and the
 * profit split. Sales tax has its own screen.
 */

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { collectsSalesTax } from "../../../lib/salesTax";
import { getFirstMonth, taxTimeYear, yearEnd, yearStart } from "../../../lib/businessYear";
import { usesChannel } from "../../../lib/features";
import { NotAdvice } from "../../papers/NotAdvice";
import { booksApi } from "../api";
import { money, shortDate, todayIso } from "../format";
import { payoutPlatforms, type ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

const PLATFORM_LABELS: Record<string, string> = { ebay: "eBay", whatnot: "Whatnot" };

/** What only a business that files this way gets: FILES_BY_TREATMENT in backend services/tax_files.py. */
const LEADS: Record<string, string> = {
  owners_return: "the P&L by the lines of Schedule C, ",
  s_corporation: "what each owner took out and put in, ",
  c_corporation: "what each owner took out and put in, ",
};

/** "third" for exactly a third, or the percentage. */
const shareWords = (words: string): string => (words === "1/3" ? "third" : words);

export function YearEndScreen({ isApprover }: ScreenProps) {
  const [year, setYear] = useState(() => taxTimeYear(todayIso()));
  const summary = useLoad(() => booksApi.yearEndSummary(year), String(year));
  const download = useAction();
  const yearAction = useAction();
  const [splitDone, setSplitDone] = useState("");
  const s = summary.data;
  // A platform that is turned off (#492) is listed only for a year with income from it.
  const platformSales = Object.entries(s?.platform_sales ?? {}).filter(
    ([channel, cents]) => cents !== 0 || usesChannel(channel),
  );
  const placeSales = Object.entries(s?.place_sales ?? {});
  const lastDay = new Date(`${yearEnd(year)}T12:00:00`);
  const lastMonth = lastDay.toLocaleString("en-US", { month: "long" });
  const isOver = todayIso() >= yearEnd(year);
  const splitDay = `${lastDay.toLocaleString("en-US", { month: "short" })} ${lastDay.getDate()}`;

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
            onChange={(e) => {
              setYear(Number(e.target.value));
              setSplitDone("");
            }}
            style={{ width: "90px" }}
          />
        </label>
        {getFirstMonth() === 1 ? null : (
          <span className="bkMuted">
            {shortDate(yearStart(year))} to {shortDate(yearEnd(year))}
          </span>
        )}
      </div>
      <div className="bkGrid">
        <Card title="Package for the accountant">
          <p className="bkMuted">
            One zip that opens with a one-page cover sheet of key totals and what each file is for, then{" "}
            {LEADS[s?.filing.treatment ?? ""] ?? ""}the P&amp;L, balance sheet, trial balance, general ledger, cost of
            goods by card, refunds and returns, unsold inventory,{" "}
            {collectsSalesTax() ? "sales tax for each state, " : ""}
            {s?.no_split_because ? "" : "partner shares, "}platform sales, receipts and the original statements. Every
            table is a CSV that opens in Excel.
          </p>
          <button
            className="btn"
            disabled={download.busy}
            onClick={() => download.run(() => booksApi.downloadYearEnd(year))}
          >
            Download the {year} package
          </button>
          <ErrorNote text={download.error} />
          {can("people") ? (
            <p className="bkMuted">
              Your accountant can also look for themselves: in Settings › Users and roles, invite them as Accountant
              with a last day. They can look at everything and download this package, change nothing, and are out after
              that day.
            </p>
          ) : null}
        </Card>
        <Card title={s?.filing.title ?? "How the business files"}>
          <LoadState {...summary}>
            {s?.filing.review ? (
              <p>
                {s.filing.review} Everything else goes on, and the package has the books as they are: no form is picked
                and nothing is split.
              </p>
            ) : s ? (
              <>
                <p>{s.filing.forms}</p>
                <p className="bkMuted">To go over with your accountant:</p>
                <ul>
                  {s.filing.checklist.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </LoadState>
        </Card>
        <Card title={s?.no_split_because ? "Net profit" : "Each partner's share"}>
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
                      <td>
                        {partner}'s {shareWords(s.share_words[partner] ?? "share")}
                      </td>
                      <td className="num">{money(cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </LoadState>
        </Card>
        {payoutPlatforms().length || platformSales.length || placeSales.length ? (
          <Card title="Platform sales for the 1099-Ks">
            <LoadState {...summary}>
              {s ? (
                <table className="bkTable">
                  <tbody>
                    {[...platformSales, ...placeSales].map(([channel, cents]) => (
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
        ) : null}
        <Card title="Profit split">
          <p className="bkMuted">
            {s?.no_split_because ||
              `Books the year's profit or loss to the partners' capital accounts by their shares and closes each
              partner's draws into capital, dated ${splitDay}. Run it once, when all of ${lastMonth} is booked and
              before you lock ${lastMonth}.`}
          </p>
          {s?.no_split_because ? null : isApprover ? (
            <button
              className="btn"
              disabled={yearAction.busy || !isOver}
              title={isOver ? undefined : `${year} ends on ${shortDate(yearEnd(year))}.`}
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
          {isOver || s?.no_split_because ? null : (
            <p className="bkMuted">
              You can split it from {shortDate(yearEnd(year))}, the last day of {year}.
            </p>
          )}
          {splitDone ? <div className="bkOk">{splitDone}</div> : null}
          <ErrorNote text={yearAction.error} />
        </Card>
      </div>
      <NotAdvice />
    </>
  );
}
