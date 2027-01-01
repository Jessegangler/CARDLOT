// Performance › What each owner gets (#430): from sales to what the business kept, and from there to each owner. Then
// what could really be paid out today, because profit is not cash. Nothing on this page books anything.

import { useState } from "react";
import { can, whoIsSeen } from "../../lib/whoIsIn";
import { parseMoney } from "../bookkeeping/format";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { todayLocal } from "./dateRange";
import { monthAfter } from "./keptLogic";
import {
  downloadOwnerPage,
  loadOwnersMoney,
  saveLogHours,
  saveWhoSees,
  tryPayOut,
  type CashNow,
  type OwnerMoney,
  type OwnersMoney,
  type PayOut,
} from "./ownersMoneyApi";
import { linesToRead, MONTHS_IN, periodWith, whatWasKept, type Period } from "./ownersMoneyLogic";
import { Problem, type PageProps } from "./page";
import { PeriodStepper, type Unit } from "./PeriodStepper";
import { money } from "./salesLogic";
import { YourEstimate } from "./YourEstimate";

const exact = (cents: number) => money(cents, true);
const amount = (cents: number | null) => (cents === null ? "" : exact(cents));
const minus = (cents: number | null) => (cents === null ? null : 0 - cents);

export function OwnersPage(props: PageProps) {
  const seen = whoIsSeen();
  if (!seen) return <OwnersFigures {...props} />;
  return (
    <section className="card">
      <p>
        {seen} can open this page. What it shows goes by whose login it is, so you can&apos;t see it as them. Go back to
        your own CARDLOT to see your own.
      </p>
    </section>
  );
}

function OwnersFigures({ openBooks }: PageProps) {
  const today = todayLocal();
  const thisMonth = today.slice(0, 7);
  const [unit, setUnit] = useState<Unit>("month");
  const [month, setMonth] = useState(thisMonth);
  const period = periodWith(unit, month);
  const soFar = period.to >= today;
  const loaded = useLoad(() => loadOwnersMoney(period.from, period.to), `${period.from} ${period.to}`);
  const step = (steps: number) => {
    const next = monthAfter(month, steps * MONTHS_IN[unit]);
    setMonth(next > thisMonth ? thisMonth : next);
  };
  const shown = loaded.data;
  return (
    <>
      <PeriodStepper
        units={["month", "quarter", "year"]}
        unit={unit}
        change={setUnit}
        shown={period.label}
        atTheEnd={soFar}
        step={step}
      />
      <Problem error={loaded.error} />
      {!shown && loaded.loading ? <div className="lbl">Loading…</div> : null}
      {shown && !loaded.error ? (
        <div className={loaded.loading ? "perf-page loading" : "perf-page"}>
          <section className="card">
            <p className="kept-sentence">{whatWasKept(shown.lines, period.label, soFar)}</p>
            <FromSalesToKept shown={shown} openBooks={openBooks} />
          </section>
          <EachOwner shown={shown} period={period} />
          {shown.owners
            .filter((owner) => owner.is_theirs)
            .map((owner) => (
              <YourEstimate key={owner.owner_id} owner={owner} period={period} today={today} saved={loaded.reload} />
            ))}
          <PayOutNow cash={shown.cash} />
          {can("business") ? <PageSettings shown={shown} saved={loaded.reload} /> : null}
        </div>
      ) : null}
    </>
  );
}

function FromSalesToKept({ shown, openBooks }: { shown: OwnersMoney } & Pick<PageProps, "openBooks">) {
  const { lines, drafts } = shown;
  return (
    <>
      <table className="kept-table">
        <tbody>
          {linesToRead(lines).map((line) => (
            <tr key={line.label}>
              <th scope="row">{line.label}</th>
              <td>{exact(line.cents)}</td>
            </tr>
          ))}
          <tr className="kept-strong kept-sum kept-result">
            <th scope="row">What the business kept</th>
            <td className={lines.kept_cents < 0 ? "minus" : undefined}>{exact(lines.kept_cents)}</td>
          </tr>
        </tbody>
      </table>
      <p className="perf-note">
        The same profit as the Profit and Loss for these dates.
        {drafts
          ? ` ${drafts === 1 ? "1 draft isn't" : `${drafts} drafts aren't`} counted: only posted entries are.`
          : ""}{" "}
        {can("see_books") ? (
          <button className="acctLink" onClick={() => openBooks("reports", "profit-and-loss")}>
            Open Profit and Loss
          </button>
        ) : null}
      </p>
    </>
  );
}

interface OwnerRow {
  label: string;
  /** Null: nothing to say for this owner. The row is left out when that is so for all of them. */
  of: (owner: OwnerMoney) => number | null;
  className?: string;
}

const OWNER_ROWS: OwnerRow[] = [
  { label: "Share of what was kept", of: (owner) => owner.share_cents, className: "kept-strong" },
  {
    label: "Income tax on it, at your own rate (estimate, ask your accountant)",
    of: (owner) => minus(owner.tax_cents),
  },
  {
    label: "Left after that estimate",
    of: (owner) => (owner.tax_cents === null ? null : owner.share_cents - owner.tax_cents),
  },
  {
    label: "Profit per hour",
    of: (owner) => (owner.minutes ? Math.floor((owner.share_cents * 60) / owner.minutes) : null),
  },
  { label: "Already took out", of: (owner) => owner.taken_out_cents },
  { label: "Was paid back (mileage, things bought with their own money)", of: (owner) => owner.paid_back_cents },
  { label: "Put in", of: (owner) => owner.put_in_cents },
  { label: "Still theirs in the business", of: (owner) => owner.still_theirs_cents, className: "kept-strong kept-sum" },
];

function EachOwner({ shown, period }: { shown: OwnersMoney; period: Period }) {
  const { busy, error, run } = useAction();
  const { owners } = shown;
  if (owners.length === 0) {
    return (
      <section className="card">
        <b>Nobody is down as an owner in this time.</b> Say who owns the business in Settings › My business.
      </section>
    );
  }
  return (
    <section className="card">
      <div className="lbl">{shown.sees_everyone ? "Each owner" : "Yours"}</div>
      {shown.note ? <p className="perf-note">{shown.note}</p> : null}
      <div className="kept-scroll">
        <table className="kept-table">
          <thead>
            <tr>
              <td />
              {owners.map((owner) => (
                <th key={owner.owner_id} scope="col">
                  {owner.name}
                  <div className="perf-note">{owner.share || "no share then"}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {OWNER_ROWS.filter((row) => owners.some((owner) => row.of(owner) !== null)).map((row) => (
              <tr key={row.label} className={row.className}>
                <th scope="row">{row.label}</th>
                {owners.map((owner) => (
                  <td key={owner.owner_id}>{amount(row.of(owner))}</td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">On one page, to print or send</th>
              {owners.map((owner) => (
                <td key={owner.owner_id}>
                  <button
                    className="acctLink"
                    disabled={busy}
                    aria-label={`PDF for ${owner.name}`}
                    onClick={() => void run(() => downloadOwnerPage(owner.owner_id, period.from, period.to))}
                  >
                    PDF
                  </button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <Problem error={error} />
      <p className="perf-note">
        “Still theirs” is everything up to the last day shown: what they put in, plus their profit, less what they took
        out. Most of it can be in cards that aren&apos;t sold yet.
      </p>
      {shown.nobodys_cents ? (
        <p className="perf-note">
          {exact(shown.nobodys_cents)} came in on days when nobody was down as an owner, so it is in nobody&apos;s
          share. Settings › My business says who owned the business when.
        </p>
      ) : null}
      {shown.paid_back_to_unknown_cents ? (
        <p className="perf-note">
          {exact(shown.paid_back_to_unknown_cents)} was paid back without saying to whom, so it is in nobody&apos;s
          column.
        </p>
      ) : null}
    </section>
  );
}

function PayOutNow({ cash }: { cash: CashNow }) {
  const rows = [
    { label: "In the bank and in cash, by the books", cents: cash.money_cents },
    { label: "Sales tax to pay", cents: -cash.sales_tax_cents },
    { label: "To pay back to owners", cents: -cash.owed_to_owners_cents },
    { label: "Bills waiting", cents: -cash.bills_cents },
  ];
  return (
    <section className="card">
      <div className="lbl">Could be paid out now</div>
      <p className="perf-note">Profit is not cash: money that is in unsold cards can&apos;t be taken out.</p>
      <table className="kept-table">
        <tbody>
          {rows
            .filter((row, index) => index === 0 || row.cents < 0) // a bill paid too much isn't waiting
            .map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{exact(row.cents)}</td>
              </tr>
            ))}
          <tr className="kept-strong kept-sum kept-result">
            <th scope="row">Could be paid out today</th>
            <td>{exact(cash.could_pay_out_cents)}</td>
          </tr>
        </tbody>
      </table>
      <TryIt />
    </section>
  );
}

function TryIt() {
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState<PayOut | null>(null);
  const { busy, error, run } = useAction();
  const cents = parseMoney(typed);
  return (
    <form
      className="owners-try"
      onSubmit={(event) => {
        event.preventDefault();
        if (cents) void run(async () => setTried(await tryPayOut(cents)));
      }}
    >
      <label>
        <span className="lbl">What if we paid out</span>
        <input
          className="in"
          inputMode="decimal"
          placeholder="$3,000"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setTried(null);
          }}
        />
      </label>
      <button className="btn2" disabled={busy || !cents || cents < 0}>
        Try it
      </button>
      <Problem error={error} />
      {tried ? (
        <div role="status">
          {tried.owners.map(([id, name, share]) => (
            <div key={id} className="kept-beside">
              <span>{name}</span>
              <b>{exact(share)}</b>
            </div>
          ))}
          <div className="kept-beside">
            <span>
              <b>Left in the bank and in cash</b>
            </span>
            <b>{exact(tried.left_cents)}</b>
          </div>
          <p className="perf-note">
            {tried.too_much ? "That is more than could be paid out today. " : ""}This only shows it. Nothing is booked.
          </p>
        </div>
      ) : null}
    </form>
  );
}

function PageSettings({ shown, saved }: { shown: OwnersMoney; saved: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <section className="card">
      <label>
        <input
          type="checkbox"
          checked={shown.only_own}
          disabled={busy}
          onChange={(event) => void run(() => saveWhoSees(event.target.checked), saved)}
        />{" "}
        Each owner sees only their own figures on this page
      </label>
      <p className="perf-note">
        You see everyone&apos;s either way. Workers never see this page. Who may open Bookkeeping can still look up each
        owner&apos;s accounts there: take that away in Settings › Users and roles if they shouldn&apos;t.
      </p>
      <label>
        <input
          type="checkbox"
          checked={shown.log_hours}
          disabled={busy}
          onChange={(event) => void run(() => saveLogHours(event.target.checked), saved)}
        />{" "}
        Owners can log their hours, for profit per hour
      </label>
      <Problem error={error} />
    </section>
  );
}
