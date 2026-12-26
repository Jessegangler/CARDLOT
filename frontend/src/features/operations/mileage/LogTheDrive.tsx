// The drive to a card show (#237), asked on the page of the finished show: who drove and where from. The show gives the
// date and where to. A route driven before fills in its miles, a new one is asked for them once. Saves the way there and
// the way back as two rows of the Mileage log.
// Home and the Mileage log remind everyone of it (ShowsWithoutDrive.tsx) until it is saved, or there was no trip.

import { useState } from "react";
import { currentOwners, currentWorkers, ownerName } from "../../../lib/owners";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { formatCents, type PartnerName } from "../../inventory/purchase/purchaseLogic";
import { addDays, dayLabel } from "../../performance/dateRange";
import "./mileage.css";
import {
  loadLegs,
  loadShowLegs,
  loadShowsWithoutDrive,
  logDrive,
  sayNoDrive,
  type ShowWithoutDrive,
} from "./mileageApi";
import {
  bothWays,
  legCents,
  legFromDraft,
  legProblems,
  looksLikeHome,
  milesLabel,
  startingPlaces,
  type Leg,
  type LegDraft,
} from "./mileageLogic";

const MOST_PLACES = 5;

/** Routes are looked up in the show's year and the one before, so January still knows them. */
async function loadDrives(show: ShowWithoutDrive) {
  const year = Number(show.show_date.slice(0, 4));
  const [logged, waiting, before, now] = await Promise.all([
    loadShowLegs(show.id),
    loadShowsWithoutDrive(),
    loadLegs(String(year - 1)),
    loadLegs(String(year)),
  ]);
  const noTrip = !logged.length && !waiting.some((each) => each.id === show.id);
  return { logged, noTrip, legs: [...before, ...now] };
}

interface LogTheDriveProps {
  show: ShowWithoutDrive;
  /** After it was saved, or someone said there was no trip. */
  changed?: () => void;
}

export function LogTheDrive({ show, changed }: LogTheDriveProps) {
  const drives = useLoad(() => loadDrives(show), String(show.id));
  const [open, setOpen] = useState<boolean | null>(null);
  const { busy, error, run } = useAction();
  if (drives.error) {
    return (
      <div role="alert" className="purchase-error">
        {drives.error}
      </div>
    );
  }
  if (!drives.data) return null;
  const { logged, noTrip, legs } = drives.data;
  const canLog = can("log_own");
  const asking = canLog && (open ?? !(logged.length || noTrip));
  const saved = (stillOpen: boolean | null) => {
    drives.reload();
    setOpen(stillOpen);
    changed?.();
  };
  const sayNoTrip = (none: boolean) =>
    void run(
      () => sayNoDrive(show.id, none),
      () => saved(null),
    );
  if (noTrip) {
    return (
      <section className="card drive" aria-label="The drive">
        <div className="mileage-month-head">
          <span>There was no trip to log for {show.name}.</span>
          <button className="btn2" hidden={!canLog} disabled={busy} onClick={() => sayNoTrip(false)}>
            Undo
          </button>
        </div>
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}
      </section>
    );
  }
  return (
    <section className="card drive" aria-label="The drive">
      <div className="mileage-month-head">
        <b>
          {logged.length
            ? "The drive is in the Mileage log"
            : canLog
              ? `Log the drive to ${show.name}?`
              : `No drive is logged yet to ${show.name}.`}
        </b>
        <div className="mileage-routes" hidden={!canLog}>
          {logged.length ? null : (
            <button className="btn2" disabled={busy} onClick={() => sayNoTrip(true)}>
              No trip to log
            </button>
          )}
          <button className="btn2" onClick={() => setOpen(!asking)}>
            {asking ? "Later" : logged.length ? "Add another driver" : "Log the drive"}
          </button>
        </div>
      </div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      {logged.map((leg) => (
        <div key={leg.id} className="drive-logged">
          <span>
            {dayLabel(leg.date)}, {ownerName(leg.driver)}: {leg.from} → {leg.to}
          </span>
          <span>
            {milesLabel(leg.tenths)} mi · {formatCents(legCents(leg))}
          </span>
        </div>
      ))}
      {asking ? <DriveForm show={show} legs={legs} saved={() => saved(false)} /> : null}
    </section>
  );
}

type Edits = Partial<Pick<LegDraft, "miles" | "parking" | "tolls">> & { skipped?: boolean };

function DriveForm({ show, legs, saved }: { show: ShowWithoutDrive; legs: Leg[]; saved: () => void }) {
  const [driver, setDriver] = useState<PartnerName | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(show.place || show.name);
  const [days, setDays] = useState([show.show_date]);
  /** What was typed in a row, by its key. */
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  const { busy, error, run } = useAction();
  const places = startingPlaces(legs).slice(0, MOST_PLACES);

  const changeRoute = (change: () => void) => {
    change();
    // Miles typed for another route are never kept.
    setEdits(Object.fromEntries(Object.entries(edits).map(([key, edit]) => [key, { ...edit, miles: undefined }])));
  };
  const edit = (key: string, change: Edits) => setEdits({ ...edits, [key]: { ...edits[key], ...change } });

  const ready = driver !== null && from.trim() !== "" && to.trim() !== "";
  // A new route is asked for its miles once: they count for the way back and the other days too.
  const typedMiles = Object.values(edits).find((each) => each.miles)?.miles;
  const rows = ready ? days.flatMap((date) => rowsOf(date)) : [];
  const driven = rows.filter((row) => !row.skipped);
  const problems = [...new Set(driven.flatMap((row) => legProblems(row.draft)))];

  function rowsOf(date: string) {
    const there = {
      date,
      driver: driver ?? "",
      category: "Card show",
      event: show.name,
      from,
      to,
      miles: "",
      milesSource: "Google Maps",
      parking: "",
      tolls: "",
      purpose: "Selling and buying cards at the show",
    };
    return bothWays(legs, there).map((draft, way) => {
      const key = `${date} ${way}`;
      const { skipped = false, miles, parking = "", tolls = "" } = edits[key] ?? {};
      return { key, skipped, draft: { ...draft, parking, tolls, miles: miles ?? (draft.miles || (typedMiles ?? "")) } };
    });
  }

  const save = () =>
    void run(
      () =>
        logDrive(
          show.id,
          driven.map((row) => legFromDraft(row.draft, "new")),
        ),
      saved,
    );

  return (
    <div className="mileage-form">
      <div className="mileage-routes" role="group" aria-label="Who drove">
        <span className="lbl">Who drove</span>
        {[...currentOwners(), ...currentWorkers()].map(({ key: partner, name }) => (
          <button
            key={partner}
            className={partner === driver ? "btn2 drive-pick on" : "btn2 drive-pick"}
            aria-pressed={partner === driver}
            onClick={() => setDriver(partner)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="mileage-routes" role="group" aria-label="Where from">
        <span className="lbl">Where from</span>
        {places.map((place) => (
          <button
            key={place}
            className={place === from ? "btn2 drive-pick on" : "btn2 drive-pick"}
            aria-pressed={place === from}
            onClick={() => changeRoute(() => setFrom(place))}
          >
            {place}
          </button>
        ))}
        <input
          className="in drive-place"
          aria-label="Another place"
          placeholder="Another place"
          value={places.includes(from) ? "" : from}
          onChange={(e) => changeRoute(() => setFrom(e.target.value))}
        />
      </div>
      {looksLikeHome(from) ? (
        <div className="purchase-warning">
          The log starts at the meeting place. The drive from home to the meeting place isn&apos;t a business drive.
        </div>
      ) : null}
      <label>
        <span className="lbl">Where to</span>
        <input className="in" value={to} onChange={(e) => changeRoute(() => setTo(e.target.value))} />
      </label>
      {ready && rows.some((row) => !row.draft.miles) ? (
        <div className="purchase-warning">
          We haven&apos;t driven this before. Read the miles off the map and type them once.{" "}
          <a className="btn2" href={mapsLink(from, to)} target="_blank" rel="noreferrer">
            Open Google Maps
          </a>
        </div>
      ) : null}
      {rows.map(({ key, skipped, draft }) => {
        const says = `${dayLabel(draft.date)}, ${draft.from} → ${draft.to}`;
        return (
          <div key={key} className="drive-row" role="group" aria-label={says}>
            <label className="drive-way">
              <input type="checkbox" checked={!skipped} onChange={() => edit(key, { skipped: !skipped })} /> {says}
            </label>
            {(["miles", "parking", "tolls"] as const).map((field) => (
              <label key={field}>
                <span className="lbl">{field}</span>
                <input
                  className="in"
                  inputMode="decimal"
                  placeholder={field === "miles" ? "" : "$0.00"}
                  disabled={skipped}
                  value={draft[field]}
                  onChange={(e) => edit(key, { [field]: e.target.value })}
                />
              </label>
            ))}
          </div>
        );
      })}
      {error || (ready && problems.length) ? (
        <div role={error ? "alert" : "status"} className={error ? "purchase-error" : "memo"}>
          {error || problems.join(" ")}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button className="btn2" onClick={() => setDays([...days, addDays(days[days.length - 1], 1)])}>
          Another day
        </button>
        <button className="btn" disabled={!driven.length || problems.length > 0 || busy} onClick={save}>
          {busy ? "Saving…" : "Save the drive"}
        </button>
      </div>
    </div>
  );
}

function mapsLink(from: string, to: string): string {
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", origin: from, destination: to })}`;
}
