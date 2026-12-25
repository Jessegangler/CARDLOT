// Mileage (flowchart B6 B) in Operations: log each one-way leg, see the year's totals, and once a month post each
// partner's legs to the books (POST /api/bookkeeping/events/mileage, a Draft for Jesse). After a leg is saved the
// way back is filled in, ready to save, and a route logged before fills in the rest of
// the form. The rules live in mileageLogic.ts. The legs are kept on the server and shared by all three partners
// (/api/mileage/legs, #76); legs kept in this browser before that are brought over once.

import { uses } from "../../../lib/features";
import { useCallback, useEffect, useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError, postJson } from "../../../lib/apiClient";
import { can } from "../../../lib/whoIsIn";
import "../../inventory/inventory.css";
import { PARTNER_LABELS, formatCents, type PartnerName } from "../../inventory/purchase/purchaseLogic";
import "./mileage.css";
import { useLoad } from "../../bookkeeping/useLoad";
import { addLeg, deleteLeg, loadLegs, loadShowsWithoutDrive, type ShowWithoutDrive } from "./mileageApi";
import { ShowsWithoutDrive } from "./ShowsWithoutDrive";
import {
  fillFromRepeat,
  findRepeatLeg,
  groupByMonth,
  legCents,
  legFromDraft,
  legProblems,
  mileageCents,
  mileageRequest,
  milesLabel,
  rateLabel,
  ratesText,
  returnLeg,
  untypedFields,
  type Leg,
  type LegDraft,
  MEETING_PLACE,
  PARTNERS,
  type MonthGroup,
} from "./mileageLogic";

const STORAGE_KEY = "cardlot_mileage_legs";
const CARD_SHOW = "Card show";
const CATEGORIES = [CARD_SHOW, "Card shop", "Post office", "Supplies", "Other"];
/** What a new drive can be for (#492). */
const categories = () => CATEGORIES.filter((category) => category !== CARD_SHOW || uses("in_person"));

/** Legs kept in this browser before the log was on the server (#76), to bring over once. */
function legsKeptHere(): Leg[] {
  try {
    const legs = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(legs) ? legs : [];
  } catch {
    return [];
  }
}

function forgetLegsKeptHere() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was kept there either.
  }
}

let bringing: Promise<void> | null = null;

/** Bring the browser's legs to the server, each once; a leg already paid keeps its entry. Then forget them here. */
function bringOver(): Promise<void> {
  // One at a time, even when the screen opens twice at once, so no leg is sent twice.
  bringing ??= sendKeptLegs().finally(() => (bringing = null));
  return bringing;
}

async function sendKeptLegs(): Promise<void> {
  const kept = legsKeptHere();
  if (!kept.length) return;
  const left: Leg[] = [];
  for (const leg of kept) {
    try {
      await addLeg(leg);
    } catch {
      left.push(leg); // tried again next time; nothing is lost
    }
  }
  if (left.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(left));
  else forgetLegsKeptHere();
}

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function blankDraft(driver: PartnerName): LegDraft {
  return {
    date: todayLocal(),
    driver,
    category: categories()[0],
    event: "",
    from: MEETING_PLACE,
    to: "",
    miles: "",
    milesSource: "Google Maps",
    parking: "",
    tolls: "",
    purpose: "",
  };
}

function monthName(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

/** "32.4 mi × 76¢ = $24.62, + $5.00 parking = $29.62" */
function legMath(leg: Leg): string {
  const math = `${milesLabel(leg.tenths)} mi × ${rateLabel(leg.date)} = ${formatCents(mileageCents(leg))}`;
  const extras = leg.parkingCents + leg.tollsCents;
  return extras === 0 ? math : `${math}, + ${formatCents(extras)} parking and tolls = ${formatCents(legCents(leg))}`;
}

/** The year's legs as a CSV in the tracker sheet's columns, for Schultz Tax. */
function downloadYear(legs: Leg[], year: string) {
  const rows = legs.filter((leg) => leg.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date));
  const header = ["Date", "Driver", "Category", "Event", "From", "To", "Miles", "Source", "Rate", "Mileage $"];
  const lines = rows.map((leg) =>
    [
      leg.date,
      PARTNER_LABELS[leg.driver],
      leg.category,
      leg.event,
      leg.from,
      leg.to,
      milesLabel(leg.tenths),
      leg.milesSource,
      rateLabel(leg.date),
      (mileageCents(leg) / 100).toFixed(2),
    ].concat([(leg.parkingCents / 100).toFixed(2), (leg.tollsCents / 100).toFixed(2), leg.purpose]),
  );
  const csv = [header.concat(["Parking $", "Tolls $", "Purpose"]), ...lines]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = `CARDLOT mileage ${year}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function MileageLog({ v }: ViewProps) {
  const me = String(v.me ?? "")
    .trim()
    .split(" ")[0]
    .toLowerCase() as PartnerName;
  const [legs, setLegs] = useState<Leg[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<LegDraft>(() => blankDraft(PARTNERS.includes(me) ? me : "lucas"));
  /** Fields the user typed in for this leg: a repeat trip never overwrites them. */
  const [typed, setTyped] = useState<ReadonlySet<keyof LegDraft>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const year = todayLocal().slice(0, 4);
  const reload = useCallback(async () => {
    try {
      setLegs(await loadLegs(year));
      setLoaded(true);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "The mileage log could not be loaded.");
    }
  }, [year]);
  useEffect(() => {
    void bringOver().finally(() => void reload());
  }, [reload]);
  const missing = useLoad(loadShowsWithoutDrive, String(legs.length));
  const driveChanged = () => {
    missing.reload();
    void reload();
  };
  const thisYear = legs.filter((leg) => leg.date.startsWith(year));
  const problems = legProblems(draft);
  const groups = groupByMonth(legs);
  const unpostedCents = legs.filter((leg) => leg.postedEntryId === null).reduce((sum, leg) => sum + legCents(leg), 0);
  const routes = [...new Map(legs.map((leg) => [`${leg.from}→${leg.to}`, leg])).values()].slice(-6).reverse();
  const places = [...new Set(legs.flatMap((leg) => [leg.from, leg.to]))].sort();

  const change = (field: keyof LegDraft, value: string) => {
    setDraft({ ...draft, [field]: value });
    setTyped(new Set([...typed, field]));
  };

  const fillRoute = (next: LegDraft, repeat: Leg | null, typedFields: ReadonlySet<keyof LegDraft>) => {
    const fields = untypedFields(next, typedFields);
    setDraft(fillFromRepeat(next, fields, repeat, blankDraft(next.driver)));
    setNote(
      repeat !== null && fields.length > 0
        ? `You've logged this trip before, so the rest is filled in from ${repeat.date}. Check the miles, and add any parking or tolls.`
        : null,
    );
  };
  const changePlace = (field: "from" | "to", value: string) => {
    const next = { ...draft, [field]: value };
    fillRoute(next, findRepeatLeg(legs, next.from, next.to), typed);
  };
  const pickRoute = (leg: Leg) => {
    // The button shows the miles, so picking it replaces miles typed earlier.
    const stillTyped = new Set([...typed].filter((field) => field !== "miles"));
    setTyped(stillTyped);
    fillRoute({ ...draft, from: leg.from, to: leg.to }, leg, stillTyped);
  };
  const clear = () => {
    setDraft(blankDraft(draft.driver));
    setTyped(new Set());
    setNote(null);
  };

  const save = async () => {
    if (problems.length > 0 || busy) return;
    setBusy("save");
    setError(null);
    try {
      const saved = await addLeg(legFromDraft(draft, "new"));
      setLegs([...legs, saved]);
      setDraft(returnLeg(draft));
      setTyped(new Set());
      setNote("Saved. The way back is filled in below: save it too, or change it.");
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "The leg was not saved. Try again.");
    }
    setBusy(null);
  };

  const post = async (group: MonthGroup) => {
    const key = `${group.month}|${group.driver}`;
    setBusy(key);
    setError(null);
    try {
      const legIds = group.legs.filter((leg) => leg.postedEntryId === null).map((leg) => Number(leg.id));
      await postJson<{ entry: { id: number } }>("/api/bookkeeping/events/mileage", {
        ...mileageRequest(group),
        leg_ids: legIds,
      });
      await reload();
      v.sayMileage?.(`Mileage for ${PARTNER_LABELS[group.driver]} saved as a draft. The approver posts it.`);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(null);
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await deleteLeg(id);
      setLegs(legs.filter((leg) => leg.id !== id));
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "The leg was not removed. Try again.");
    }
  };

  return (
    <div className="mileage">
      <ShowsWithoutDrive version={String(legs.length)} changed={driveChanged} />
      <div className="mileage-totals">
        <div className="card mileage-total">
          <span className="lbl">Business miles, {year}</span>
          <b>{milesLabel(thisYear.reduce((sum, leg) => sum + leg.tenths, 0))}</b>
          <small>{thisYear.length} legs</small>
        </div>
        <div className="card mileage-total">
          <span className="lbl">Mileage amount</span>
          <b>{formatCents(thisYear.reduce((sum, leg) => sum + mileageCents(leg), 0))}</b>
          <small>{ratesText(year)}</small>
        </div>
        <div className="card mileage-total">
          <span className="lbl">Parking + tolls</span>
          <b>{formatCents(thisYear.reduce((sum, leg) => sum + leg.parkingCents + leg.tollsCents, 0))}</b>
          <small>kept separate</small>
        </div>
        <div className="card mileage-total">
          <span className="lbl">Not posted yet</span>
          <b>{formatCents(unpostedCents)}</b>
          <button
            className="btn2"
            hidden={!can("export")}
            onClick={() => downloadYear(legs, year)}
            disabled={thisYear.length === 0}
          >
            Download {year} for Schultz Tax
          </button>
        </div>
      </div>
      {!loaded && !error ? <div className="lbl">Loading the mileage log…</div> : null}

      <div className="card mileage-form" hidden={!can("log_own")}>
        <b>Log a leg (one way)</b>
        <div className="lbl">
          From the meeting place to the show or shop, and back. Not from home to the meeting place.
        </div>
        {routes.length > 0 ? (
          <div className="mileage-routes">
            <span className="lbl">Saved routes</span>
            {routes.map((leg) => (
              <button key={leg.id} className="chip card-table-view" onClick={() => pickRoute(leg)}>
                {leg.from} → {leg.to} · {milesLabel(leg.tenths)} mi
              </button>
            ))}
          </div>
        ) : null}
        <datalist id="mileage-places">
          {places.map((place) => (
            <option key={place} value={place} />
          ))}
        </datalist>
        <div className="purchase-grid">
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={draft.date} onChange={(e) => change("date", e.target.value)} />
          </label>
          <label>
            <span className="lbl">Driver *</span>
            <select className="in" value={draft.driver} onChange={(e) => change("driver", e.target.value)}>
              {PARTNERS.map((partner) => (
                <option key={partner} value={partner}>
                  {PARTNER_LABELS[partner]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="lbl">Trip for</span>
            <select className="in" value={draft.category} onChange={(e) => change("category", e.target.value)}>
              {categories().map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="lbl">Event</span>
            <input
              className="in"
              value={draft.event}
              onChange={(e) => change("event", e.target.value)}
              placeholder="Name of the show or shop"
            />
          </label>
          <label>
            <span className="lbl">From *</span>
            <input
              className="in"
              list="mileage-places"
              value={draft.from}
              onChange={(e) => changePlace("from", e.target.value)}
            />
          </label>
          <label>
            <span className="lbl">To *</span>
            <input
              className="in"
              list="mileage-places"
              value={draft.to}
              onChange={(e) => changePlace("to", e.target.value)}
              placeholder="Where you drove"
            />
          </label>
          <label>
            <span className="lbl">Miles *</span>
            <input
              className="in"
              value={draft.miles}
              onChange={(e) => change("miles", e.target.value)}
              placeholder="0.0"
              inputMode="decimal"
            />
          </label>
          <label>
            <span className="lbl">Miles from</span>
            <select className="in" value={draft.milesSource} onChange={(e) => change("milesSource", e.target.value)}>
              <option>Google Maps</option>
              <option>Odometer</option>
            </select>
          </label>
          <label>
            <span className="lbl">Parking</span>
            <input
              className="in"
              value={draft.parking}
              onChange={(e) => change("parking", e.target.value)}
              placeholder="$0.00"
            />
          </label>
          <label>
            <span className="lbl">Tolls</span>
            <input
              className="in"
              value={draft.tolls}
              onChange={(e) => change("tolls", e.target.value)}
              placeholder="$0.00"
            />
          </label>
          <label className="mileage-purpose">
            <span className="lbl">What it was for *</span>
            <input
              className="in"
              value={draft.purpose}
              onChange={(e) => change("purpose", e.target.value)}
              placeholder="Buying cards at the show"
            />
          </label>
        </div>
        {draft.miles && problems.length === 0 ? (
          <div className="mileage-math">{legMath(legFromDraft(draft, "preview"))}</div>
        ) : null}
        {note ? <div className="purchase-warning">{note}</div> : null}
        <div className="purchase-actions">
          <button className="btn2" onClick={clear}>
            Clear
          </button>
          <button className="btn" disabled={problems.length > 0 || busy !== null} onClick={() => void save()}>
            {busy === "save" ? "Saving…" : "Save leg"}
          </button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      {groups.map((group) => (
        <div key={`${group.month}|${group.driver}`} className="card mileage-month">
          <div className="mileage-month-head">
            <b>
              {monthName(group.month)} · {PARTNER_LABELS[group.driver]}
            </b>
            <span>
              {milesLabel(group.tenths)} mi · {formatCents(group.cents)}
            </span>
            {group.posted ? (
              <span className="chip card-status card-status-listed">Posted</span>
            ) : (
              <button className="btn" hidden={!can("keep_books")} disabled={busy !== null} onClick={() => post(group)}>
                {busy === `${group.month}|${group.driver}` ? "Posting…" : "Post to the books"}
              </button>
            )}
          </div>
          {group.posted ? null : <MissingDrives shows={missing.data} month={group.month} />}
          <table className="purchase-lines">
            <tbody>
              {group.legs.map((leg) => (
                <tr key={leg.id}>
                  <td>{leg.date}</td>
                  <td>
                    {leg.from} → {leg.to}
                    <div className="memo">{[leg.event, leg.purpose].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="amount">{milesLabel(leg.tenths)} mi</td>
                  <td className="amount">{formatCents(legCents(leg))}</td>
                  <td className="amount">
                    {leg.postedEntryId === null ? (
                      <button
                        hidden={!can("log_own")}
                        className="btn2"
                        onClick={() => void remove(leg.id)}
                        aria-label={`Remove leg ${leg.date}`}
                      >
                        ✕
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** Before a month is posted: the shows in it that still have no drive. */
function MissingDrives({ shows, month }: { shows: ShowWithoutDrive[] | null; month: string }) {
  const names = (shows ?? []).filter((show) => show.show_date.startsWith(month)).map((show) => show.name);
  if (!names.length) return null;
  return (
    <div className="purchase-warning">
      No drive is logged yet for {names.join(", ")}. Log it before you post the month, or say there was no trip.
    </div>
  );
}
