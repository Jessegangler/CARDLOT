/** Operations › History: grouping the business's event log. Pure functions. */

export interface HistoryEvent {
  id: string;
  /** "2026-12-20 15:12", local time. */
  ts: string;
  /** The area: Purchases, Sales, Shipping, Bookkeeping, … */
  cat: string;
  /** A partner, or CARDLOT for what the app did by itself. */
  who: string;
  text: string;
  /** The card show it is about, if any. */
  cardShowId?: number | null;
  /** The line that plays the recap of that card show. */
  recap?: boolean;
}

/** Newest day first, newest event first within a day. */
export function byDay(events: HistoryEvent[]): { day: string; events: HistoryEvent[] }[] {
  const days = new Map<string, HistoryEvent[]>();
  for (const event of [...events].sort((a, b) => b.ts.localeCompare(a.ts))) {
    const day = event.ts.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return [...days].map(([day, list]) => ({ day, events: list }));
}

export function dayHeading(ts: string): string {
  const [year, month, day] = ts.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** "15:12" → "3:12 PM". */
export function timeLabel(ts: string): string {
  const [hours, minutes] = ts.slice(11, 16).split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/** A run of the same step by the same person within an hour, shown as one line ("Lucas listed 10 cards"). */
export interface EventGroup {
  id: string;
  /** The newest event's time. */
  ts: string;
  cat: string;
  who: string;
  /** One event: its own text. Several: a summary such as "Listed 10 cards on eBay". */
  text: string;
  events: HistoryEvent[];
}

/** How close together repeats of one step must be to share a line. */
export const GROUP_MINUTES = 60;

/** The step an event records: its area and first word ("Listings: Listed"), so different steps never merge. */
function stepOf(event: HistoryEvent): string {
  return `${event.who}|${event.cat}|${event.text.split(" ")[0].toLowerCase()}`;
}

function minutes(ts: string): number {
  const [year, month, day] = ts.slice(0, 10).split("-").map(Number);
  const [hours, mins] = ts.slice(11, 16).split(":").map(Number);
  return Date.UTC(year, month - 1, day, hours, mins) / 60000;
}

/** "Listed" → "Listed 10 cards": what each repeated step is counted in. */
const COUNTED: Record<string, string> = {
  listed: "cards",
  posted: "entries",
  drafted: "entries",
  reversed: "entries",
  reconciled: "bank lines",
  crossed: "tasks",
};

function summary(events: HistoryEvent[]): string {
  if (events.length === 1) return events[0].text;
  const verb = events[0].text.split(" ")[0];
  const noun = COUNTED[verb.toLowerCase()];
  return noun ? `${verb} ${events.length} ${noun}` : `${events[0].text} (and ${events.length - 1} more like it)`;
}

/**
 * Newest first. Each run of one person repeating one step, every repeat within GROUP_MINUTES of the one before,
 * becomes a single group; anything else stays on its own.
 */
export function groupEvents(events: HistoryEvent[]): EventGroup[] {
  const groups: EventGroup[] = [];
  const open = new Map<string, { group: EventGroup; oldest: number }>();
  for (const event of [...events].sort((a, b) => b.ts.localeCompare(a.ts))) {
    const step = stepOf(event);
    const at = minutes(event.ts);
    const current = open.get(step);
    if (current && current.oldest - at <= GROUP_MINUTES) {
      current.group.events.push(event);
      current.oldest = at;
      continue;
    }
    const group = { id: event.id, ts: event.ts, cat: event.cat, who: event.who, text: "", events: [event] };
    groups.push(group);
    open.set(step, { group, oldest: at });
  }
  for (const group of groups) group.text = summary(group.events);
  return groups;
}
