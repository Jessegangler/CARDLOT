/**
 * Mileage rules (flowchart B6 B, and the CARDLOT Travel Mileage Tracker sheet). One row per one-way leg; the
 * driver logs only meeting place → show or shop → back (home → meeting place is never logged). Each leg is paid
 * at the IRS business rate for its date; parking and tolls are kept apart and added on. Once a month each
 * partner's legs are posted together: debit 6440 Vehicle Expense, credit 2220 Due to Member for that partner.
 * Pure functions in whole cents (miles to one decimal place).
 */

import { dayLabel } from "../../performance/dateRange";
import { parseDollarsToCents, type PartnerName } from "../../inventory/purchase/purchaseLogic";

export const PARTNERS: PartnerName[] = ["jesse", "lucas", "jaren"];
export const MEETING_PLACE = "Meeting place (Lucas's)";

export interface Leg {
  id: string;
  date: string;
  driver: PartnerName;
  category: string;
  event: string;
  from: string;
  to: string;
  /** Miles as tenths, e.g. 32.4 → 324, so sums never pick up float error. */
  tenths: number;
  milesSource: string;
  parkingCents: number;
  tollsCents: number;
  purpose: string;
  /** Set once the month is posted, so a leg is never paid twice. */
  postedEntryId: number | null;
}

/**
 * IRS business standard mileage rate, in tenths of a cent per mile, by the first day it applies.
 * 2026: 72.5¢ Jan–Jun (IR-2025-128), 76¢ Jul–Dec (IR-2026-29). Add a line when the IRS sets a new rate.
 */
const RATES: { from: string; tenthsOfCent: number }[] = [
  { from: "2025-01-01", tenthsOfCent: 700 },
  { from: "2026-01-01", tenthsOfCent: 725 },
  { from: "2026-07-01", tenthsOfCent: 760 },
];

export function rateFor(date: string): number {
  let rate = RATES[0].tenthsOfCent;
  for (const step of RATES) if (date >= step.from) rate = step.tenthsOfCent;
  return rate;
}

export function rateLabel(date: string): string {
  return `${rateFor(date) / 10}¢`;
}

/** The year's rates in order: "72.5¢, then 76¢ from Jul 1". */
export function ratesText(year: number | string): string {
  const changes = RATES.filter(({ from }) => from > `${year}-01-01` && from <= `${year}-12-31`);
  const later = changes.map(({ from }) => `, then ${rateLabel(from)} from ${dayLabel(from)}`);
  return `${rateLabel(`${year}-01-01`)}${later.join("")}`;
}

/** Miles × rate, rounded half up to the cent, the same as the server (`Trip.amount_cents`). */
export function mileageCents(leg: Pick<Leg, "date" | "tenths">): number {
  // tenths of a mile × tenths of a cent = hundredths of a cent.
  return Math.floor((leg.tenths * rateFor(leg.date) + 50) / 100);
}

export function legCents(leg: Leg): number {
  return mileageCents(leg) + leg.parkingCents + leg.tollsCents;
}

/** "32.4" → 324 tenths; anything that isn't a distance → null. */
export function parseMiles(text: string): number | null {
  const cleaned = text.trim();
  if (!/^\d+(\.\d)?$/.test(cleaned)) return null;
  const [whole, tenth = "0"] = cleaned.split(".");
  return Number(whole) * 10 + Number(tenth);
}

export function milesLabel(tenths: number): string {
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

export interface LegDraft {
  date: string;
  driver: PartnerName;
  category: string;
  event: string;
  from: string;
  to: string;
  miles: string;
  milesSource: string;
  parking: string;
  tolls: string;
  purpose: string;
}

export function legProblems(draft: LegDraft): string[] {
  const problems: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) problems.push("Pick the date.");
  if (draft.from.trim() === "" || draft.to.trim() === "") problems.push("Fill in where from and where to.");
  const tenths = parseMiles(draft.miles);
  if (tenths === null || tenths <= 0) problems.push("Enter the miles, like 32.4.");
  if (parseDollarsToCents(draft.parking) === null) problems.push("Parking is not a dollar amount.");
  if (parseDollarsToCents(draft.tolls) === null) problems.push("Tolls is not a dollar amount.");
  if (draft.purpose.trim() === "") problems.push("Say what the trip was for (the IRS asks).");
  return problems;
}

export function legFromDraft(draft: LegDraft, id: string): Leg {
  return {
    id,
    date: draft.date,
    driver: draft.driver,
    category: draft.category,
    event: draft.event.trim(),
    from: draft.from.trim(),
    to: draft.to.trim(),
    tenths: parseMiles(draft.miles) ?? 0,
    milesSource: draft.milesSource,
    parkingCents: parseDollarsToCents(draft.parking) ?? 0,
    tollsCents: parseDollarsToCents(draft.tolls) ?? 0,
    purpose: draft.purpose.trim(),
    postedEntryId: null,
  };
}

/** The way back: same day, driver, event and miles, from and to swapped. Parking and tolls start empty. */
export function returnLeg(draft: LegDraft): LegDraft {
  return { ...draft, from: draft.to, to: draft.from, parking: "", tolls: "" };
}

/** What a repeat trip fills in. Parking and tolls are left out: they are real money paid that day, not a habit. */
const REPEAT_FIELDS = ["category", "event", "miles", "milesSource", "purpose"] as const;
export type RepeatField = (typeof REPEAT_FIELDS)[number];

/** Place names compare without regard to capitals or extra spaces. */
function placeKey(place: string): string {
  return place.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The newest logged leg on this route, or null. A leg in the same direction wins, because the drive back can be a
 * different distance; otherwise the newest leg the other way is used.
 */
export function findRepeatLeg(legs: Leg[], from: string, to: string): Leg | null {
  const start = placeKey(from);
  const end = placeKey(to);
  if (start === "" || end === "") return null;
  const newest = (legFrom: string, legTo: string) =>
    legs
      .filter((leg) => placeKey(leg.from) === legFrom && placeKey(leg.to) === legTo)
      .reduce<Leg | null>((best, leg) => (best === null || leg.date >= best.date ? leg : best), null);
  return newest(start, end) ?? newest(end, start);
}

/** Where a day's driving started before: the meeting place, then the others, the newest first. */
export function startingPlaces(legs: Leg[]): string[] {
  const first = new Map<string, Leg>();
  for (const leg of legs) {
    const day = `${leg.date}|${leg.driver}`;
    const known = first.get(day);
    if (!known || Number(leg.id) < Number(known.id)) first.set(day, leg);
  }
  const newest = [...first.values()].sort((a, b) => b.date.localeCompare(a.date));
  return [
    ...new Map([MEETING_PLACE, ...newest.map((leg) => leg.from)].map((place) => [placeKey(place), place])).values(),
  ];
}

/** The drive from home to the meeting place is never logged. */
export function looksLikeHome(place: string): boolean {
  return /\b(home|house)\b/i.test(place);
}

/** The way there and the way back on one day. The miles come from the newest drive on that route, or stay empty. */
export function bothWays(legs: Leg[], there: LegDraft): LegDraft[] {
  const back = returnLeg(there);
  const known = findRepeatLeg(legs, there.from, there.to);
  if (!known) return [there, back];
  const knownBack = findRepeatLeg(legs, back.from, back.to) ?? known;
  const filled = (draft: LegDraft, repeat: Leg) => ({
    ...draft,
    miles: milesLabel(repeat.tenths),
    milesSource: repeat.milesSource,
    purpose: repeat.purpose || draft.purpose,
  });
  return [filled(there, known), filled(back, knownBack)];
}

/** The repeat fields the user hasn't typed in, so they can follow the route. An emptied field counts as untyped. */
export function untypedFields(draft: LegDraft, typed: ReadonlySet<keyof LegDraft>): RepeatField[] {
  return REPEAT_FIELDS.filter((field) => !typed.has(field) || draft[field].trim() === "");
}

/**
 * Fill `fields` from the repeat leg. On a new route they go back to `blank`, so the last route's miles are never
 * saved against a different one.
 */
export function fillFromRepeat(draft: LegDraft, fields: RepeatField[], repeat: Leg | null, blank: LegDraft): LegDraft {
  const source = repeat === null ? blank : { ...repeat, miles: milesLabel(repeat.tenths) };
  const next = { ...draft };
  for (const field of fields) next[field] = source[field];
  return next;
}

export interface MonthGroup {
  month: string;
  driver: PartnerName;
  legs: Leg[];
  tenths: number;
  cents: number;
  posted: boolean;
}

/** Legs grouped by month and driver, newest month first: what gets posted together. */
export function groupByMonth(legs: Leg[]): MonthGroup[] {
  const groups = new Map<string, MonthGroup>();
  for (const leg of legs) {
    const month = leg.date.slice(0, 7);
    const key = `${month}|${leg.driver}`;
    const group = groups.get(key) ?? { month, driver: leg.driver, legs: [], tenths: 0, cents: 0, posted: true };
    group.legs.push(leg);
    group.tenths += leg.tenths;
    group.cents += legCents(leg);
    group.posted = group.posted && leg.postedEntryId !== null;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.month.localeCompare(a.month) || a.driver.localeCompare(b.driver));
}

/** Last day of a "YYYY-MM" month, the date the monthly entry is booked on. */
export function monthEnd(month: string): string {
  const [year, number] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

/** Body for POST /api/bookkeeping/events/mileage (`MileageIn`): the unposted legs of one month for one partner. */
export function mileageRequest(group: MonthGroup) {
  return {
    entry_date: monthEnd(group.month),
    partner: group.driver,
    post_now: false,
    trips: group.legs
      .filter((leg) => leg.postedEntryId === null)
      .map((leg) => ({
        trip_date: leg.date,
        miles: milesLabel(leg.tenths),
        rate_cents_per_mile: String(rateFor(leg.date) / 10),
        parking_cents: leg.parkingCents,
        tolls_cents: leg.tollsCents,
        purpose: [leg.event, `${leg.from} → ${leg.to}`, leg.purpose].filter(Boolean).join(" · "),
      })),
  };
}
