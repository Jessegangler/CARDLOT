// What an owner types for themselves on "What each owner gets" (#430): the tax rate for their estimate, and their hours.

import { useState } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { shortDate } from "../bookkeeping/format";
import { addHours, loadHours, removeHours, saveTaxRate, type OwnerMoney } from "./ownersMoneyApi";
import { hoursText, minutesOf, rateOf, rateText, type Period } from "./ownersMoneyLogic";
import { Problem } from "./page";

interface YourEstimateProps {
  owner: OwnerMoney;
  period: Period;
  today: string;
  saved: () => void;
}

export function YourEstimate({ owner, period, today, saved }: YourEstimateProps) {
  const [typed, setTyped] = useState(rateText(owner.tax_rate));
  const { busy, error, run } = useAction();
  const rate = rateOf(typed);
  return (
    <section className="card" aria-label={`For ${owner.name}`}>
      <div className="lbl">For {owner.name}</div>
      <form
        className="owners-try"
        onSubmit={(event) => {
          event.preventDefault();
          if (rate !== undefined) void run(() => saveTaxRate(owner.owner_id, rate), saved);
        }}
      >
        <label>
          <span className="lbl">Your income tax rate, in %</span>
          <input
            className="in"
            inputMode="decimal"
            placeholder="No estimate"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <button className="btn2" disabled={busy || rate === undefined || rate === owner.tax_rate}>
          Save
        </button>
      </form>
      <p className="perf-note">
        Only for an estimate of the tax on your share. CARDLOT doesn&apos;t know your rate: ask your accountant. No
        other login sees it.
      </p>
      <Problem error={error} />
      {owner.minutes === null ? null : <Hours owner={owner} period={period} today={today} saved={saved} />}
    </section>
  );
}

function Hours({ owner, period, today, saved }: YourEstimateProps) {
  const [day, setDay] = useState(today);
  const [typed, setTyped] = useState("");
  const { busy, error, run } = useAction();
  const logged = useLoad(
    () => loadHours(owner.owner_id, period.from, period.to),
    `${owner.owner_id} ${period.from} ${period.to}`,
  );
  const minutes = minutesOf(typed);
  const changed = () => {
    setTyped("");
    logged.reload();
    saved();
  };
  return (
    <>
      <form
        className="owners-try"
        onSubmit={(event) => {
          event.preventDefault();
          if (minutes) void run(() => addHours(owner.owner_id, day, minutes), changed);
        }}
      >
        <label>
          <span className="lbl">Day</span>
          <input className="in" type="date" max={today} value={day} onChange={(event) => setDay(event.target.value)} />
        </label>
        <label>
          <span className="lbl">Hours</span>
          <input
            className="in"
            placeholder="1.5 or 1:30"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <button className="btn2" disabled={busy || !minutes || !day}>
          Add hours
        </button>
      </form>
      <Problem error={error || logged.error} />
      {(logged.data ?? []).map((each) => (
        <div key={each.id} className="kept-beside">
          <span>
            {shortDate(each.day)}: {hoursText(each.minutes)} hours
          </span>
          <button
            className="acctLink"
            disabled={busy}
            aria-label={`Remove the hours of ${shortDate(each.day)}`}
            onClick={() => void run(() => removeHours(each.id), changed)}
          >
            Remove
          </button>
        </div>
      ))}
    </>
  );
}
