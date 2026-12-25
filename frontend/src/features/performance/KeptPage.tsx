// Performance › What we kept (#330): what the business sold, what that cost, and what was left, for a month beside a
// usual month or for a year. The figures are the Profit and Loss's; what people mix up with a cost stands beside them.

import { useState } from "react";
import { businessYear, monthsIntoYear, yearEnd } from "../../lib/businessYear";
import { booksApi } from "../bookkeeping/api";
import { transactionsFocus } from "../bookkeeping/screens/reports/reportList";
import { useLoad } from "../bookkeeping/useLoad";
import { BesideTheProfit } from "./BesideTheProfit";
import { KeptTable, type KeptColumn } from "./KeptTable";
import { todayLocal } from "./dateRange";
import {
  inOneSentence,
  lastDayOf,
  linesOf,
  monthAfter,
  monthName,
  readKeptYear,
  usualMonth,
  type KeptYear,
  type UsualMonth,
} from "./keptLogic";
import { Problem, type PageProps } from "./page";
import { loadBesideProfit, type MonthBeside } from "./performanceApi";
import { money } from "./salesLogic";

/** The business year's first month up to `last`, a month like "2026-10". */
async function loadYear(last: string): Promise<{ year: KeptYear; beside: MonthBeside[] }> {
  const months = monthsIntoYear(last) + 1;
  const [statement, beside] = await Promise.all([
    booksApi.statement("profit-and-loss", {
      date_from: `${last}-01`,
      date_to: lastDayOf(last),
      compare: months - 1,
      by: "month",
    }),
    loadBesideProfit(businessYear(last)),
  ]);
  return { year: readKeptYear(statement), beside: beside.slice(0, months) };
}

export function KeptPage({ openBooks, openPage }: PageProps) {
  const thisMonth = todayLocal().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [wholeYear, setWholeYear] = useState(false);
  const yearNumber = businessYear(month);
  // The whole year up to today, so that going from month to month loads nothing.
  const thisYear = yearNumber === businessYear(thisMonth);
  const last = thisYear ? thisMonth : yearEnd(yearNumber).slice(0, 7);
  const loaded = useLoad(() => loadYear(last), last);

  const step = (steps: number) => {
    const next = monthAfter(month, wholeYear ? steps * 12 : steps);
    setMonth(next > thisMonth ? thisMonth : next);
  };
  const atTheEnd = wholeYear ? thisYear : month === thisMonth;
  const unit = wholeYear ? "year" : "month";
  return (
    <>
      <div className="kept-pick">
        <span className="kept-switch" role="group" aria-label="Show">
          <button className={wholeYear ? "btn2" : "btn"} aria-pressed={!wholeYear} onClick={() => setWholeYear(false)}>
            Month
          </button>
          <button className={wholeYear ? "btn" : "btn2"} aria-pressed={wholeYear} onClick={() => setWholeYear(true)}>
            Year
          </button>
        </span>
        <span className="kept-step">
          <button className="btn2" aria-label={`The ${unit} before`} onClick={() => step(-1)}>
            ‹
          </button>
          <b className="kept-shown">{wholeYear ? yearNumber : `${monthName(month)} ${month.slice(0, 4)}`}</b>
          <button className="btn2" aria-label={`The ${unit} after`} disabled={atTheEnd} onClick={() => step(1)}>
            ›
          </button>
        </span>
        {atTheEnd ? <span className="perf-note">so far</span> : null}
      </div>
      <Problem error={loaded.error} />
      {loaded.loading ? <div className="lbl">Loading…</div> : null}
      {loaded.data && !loaded.loading && !loaded.error ? (
        <Shown
          {...loaded.data}
          month={wholeYear ? null : month}
          thisMonth={thisMonth}
          openMonth={(picked) => {
            setMonth(picked);
            setWholeYear(false);
          }}
          openBooks={openBooks}
          openPage={openPage}
        />
      ) : null}
    </>
  );
}

interface ShownProps extends Pick<PageProps, "openBooks" | "openPage"> {
  year: KeptYear;
  beside: MonthBeside[];
  /** Null for the whole year. */
  month: string | null;
  thisMonth: string;
  openMonth: (month: string) => void;
}

function Shown({ year, beside, month, thisMonth, openMonth, openBooks, openPage }: ShownProps) {
  const index = month === null ? undefined : year.months.indexOf(month);
  const period = month === null ? String(businessYear(year.months[0])) : monthName(month);
  const soFar = (month ?? year.months[year.months.length - 1]) === thisMonth;
  const usual = index === undefined ? null : usualMonth(year, beside, index);
  const shownBeside = index === undefined ? beside : [beside[index]];
  const drafts = shownBeside.reduce((total, one) => total + one.drafts, 0);
  const hasFigures = index === undefined ? year.hasFigures.some(Boolean) : year.hasFigures[index];
  const dates = {
    from: `${month ?? year.months[0]}-01`,
    to: lastDayOf(month ?? year.months[year.months.length - 1]),
  };
  const openAccount = (accountId: number) => openBooks("reports", transactionsFocus(accountId, dates));
  const columns = index === undefined ? yearColumns(year) : monthColumns(year, index, soFar, usual);
  return (
    <>
      {drafts ? (
        <div className="card kept-drafts">
          <span>
            {drafts === 1 ? "1 draft" : `${drafts} drafts`} in {period} {drafts === 1 ? "isn't" : "aren't"} counted yet.
            Only posted entries are.
          </span>
          <button className="btn2" onClick={() => openBooks("home")}>
            Open Bookkeeping
          </button>
        </div>
      ) : null}
      {hasFigures ? (
        <section className="card">
          <p className="kept-sentence">
            {inOneSentence(linesOf(year, index), soFar ? `So far in ${period}` : `In ${period}`)}
          </p>
          {index === undefined ? <KeptChart year={year} openMonth={openMonth} /> : null}
          <KeptTable
            year={year}
            columns={columns}
            openMonth={openMonth}
            openAccount={openAccount}
            openFees={() => openPage("fees")}
          />
          {usual ? (
            <p className="perf-note">
              <b>Usual month:</b> if running costs were spread evenly over the year. It is the average of{" "}
              {usual.months === 1 ? "1 month" : `${usual.months} months`}
              {usual.rough ? ", so it is still rough" : ""}, and it changes nothing in the books.
            </p>
          ) : null}
          <p className="perf-note">
            The same figures as the Profit and Loss for these dates.{" "}
            <button className="acctLink" onClick={() => openBooks("reports", "profit-and-loss")}>
              Open Profit and Loss
            </button>
          </p>
        </section>
      ) : (
        <section className="card kept-empty">
          <b>
            No sales and no costs are booked in {period}
            {soFar ? " yet" : ""}.
          </b>
          <p>This page reads the books, not the inventory&apos;s list of sales. It fills in once entries are posted.</p>
          <button className="btn2" onClick={() => openBooks("home")}>
            Open Bookkeeping
          </button>
        </section>
      )}
      <BesideTheProfit months={shownBeside} />
    </>
  );
}

function monthColumns(year: KeptYear, index: number, soFar: boolean, usual: UsualMonth | null): KeptColumn[] {
  const column: KeptColumn = {
    key: "month",
    label: monthName(year.months[index]) + (soFar ? " so far" : ""),
    lines: linesOf(year, index),
    of: (category) => category.cents[index],
  };
  if (!usual) return [column];
  return [
    column,
    {
      key: "usual",
      label: "Usual month",
      lines: { running: usual.running, kept: usual.kept },
      of: usual.of,
    },
  ];
}

function yearColumns(year: KeptYear): KeptColumn[] {
  const total = (cents: number[]) => cents.reduce((sum, amount) => sum + amount, 0);
  return [
    ...year.months.map((month, index) => ({
      key: month,
      label: monthName(month).slice(0, 3),
      month,
      lines: linesOf(year, index),
      of: (category: { cents: number[] }) => category.cents[index],
    })),
    { key: "total", label: "Total", lines: linesOf(year), of: (category) => total(category.cents) },
  ];
}

/** Tallest bar, in percent of the space above or below the line, leaving room for its amount. */
const TALLEST_BAR_PERCENT = 82;

/** What was kept, month by month: up from the line, or down for a loss. */
function KeptChart({ year, openMonth }: { year: KeptYear; openMonth: (month: string) => void }) {
  const kept = year.months.map((_, index) => linesOf(year, index).kept);
  const highest = Math.max(1, ...kept.map(Math.abs));
  const hasLoss = kept.some((cents) => cents < 0);
  return (
    <>
      <div className="perf-card-head">
        <div className="lbl">Kept, by month</div>
        <div className="perf-note">Click a month to open it</div>
      </div>
      <div className={hasLoss ? "kept-bars with-loss" : "kept-bars"}>
        {year.months.map((month, index) => {
          const cents = kept[index];
          const bar = (
            <>
              <span className="perf-bar-value">{cents ? money(cents) : ""}</span>
              <span className="kept-fill" style={{ height: `${(TALLEST_BAR_PERCENT * Math.abs(cents)) / highest}%` }} />
            </>
          );
          return (
            <button key={month} aria-label={`${monthName(month)} ${money(cents)}`} onClick={() => openMonth(month)}>
              <span className="kept-gain">{cents >= 0 ? bar : null}</span>
              {hasLoss ? <span className="kept-loss">{cents < 0 ? bar : null}</span> : null}
              <span className="perf-bar-label">{monthName(month).slice(0, 3)}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
