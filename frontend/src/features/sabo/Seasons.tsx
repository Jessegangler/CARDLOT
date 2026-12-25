// Each sport's usual season, which decides when a card has sat too long (#264). Shared by the business: any partner can
// change a day, the accountant's login only reads, and each change shows in History.

import { useState } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadSeasons, saveSeason, type Season } from "./satTooLongApi";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function Seasons({ canChange }: { canChange: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button className="btn2" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide the seasons" : "Each sport's season"}
      </button>
      {open ? <SeasonTable canChange={canChange} /> : null}
    </div>
  );
}

function SeasonTable({ canChange }: { canChange: boolean }) {
  const seasons = useLoad(loadSeasons);
  const save = useAction();
  if (!seasons.data) return <div className="sbWhat">{seasons.error || "Loading…"}</div>;
  return (
    <>
      <div className="sbWhat">
        A card has sat too long once we&apos;ve had it through one full season and the next is halfway. Exact dates for
        each year aren&apos;t needed. Other sports go by days, on What Sabo watches.
      </div>
      {save.error ? (
        <div role="alert" className="purchase-error">
          {save.error}
        </div>
      ) : null}
      <div className="wide-table">
        <table className="sbTable">
          <thead>
            <tr>
              <th>Sport</th>
              <th>Starts</th>
              <th>Ends</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {seasons.data.map((season) => (
              <SeasonRow
                key={JSON.stringify(season)}
                season={season}
                locked={!canChange || save.busy}
                save={(changed) => save.run(() => saveSeason(changed), seasons.reload)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SeasonRow({ season, locked, save }: { season: Season; locked: boolean; save: (changed: Season) => void }) {
  const [typed, setTyped] = useState(season);
  const changed = JSON.stringify(typed) !== JSON.stringify(season);
  const day = (which: "start" | "end") => {
    const [monthKey, dayKey] = [`${which}_month`, `${which}_day`] as [
      "start_month" | "end_month",
      "start_day" | "end_day",
    ];
    return (
      <>
        <select
          className="in"
          aria-label={`${season.sport} ${which} month`}
          style={{ width: "auto" }}
          disabled={locked}
          value={typed[monthKey]}
          onChange={(e) => setTyped({ ...typed, [monthKey]: Number(e.target.value) })}
        >
          {MONTHS.map((month, index) => (
            <option key={month} value={index + 1}>
              {month}
            </option>
          ))}
        </select>{" "}
        <input
          className="in"
          type="number"
          min={1}
          max={31}
          aria-label={`${season.sport} ${which} day`}
          style={{ width: "70px" }}
          disabled={locked}
          value={typed[dayKey] || ""}
          onChange={(e) => setTyped({ ...typed, [dayKey]: Number(e.target.value) })}
        />
      </>
    );
  };
  return (
    <tr>
      <td>{season.sport}</td>
      <td>{day("start")}</td>
      <td>{day("end")}</td>
      <td>
        {changed ? (
          <button className="btn2" disabled={locked} onClick={() => save(typed)}>
            Save
          </button>
        ) : null}
      </td>
    </tr>
  );
}
