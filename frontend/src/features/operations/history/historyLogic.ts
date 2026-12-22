/** Operations › History: filtering and grouping the business's event log. Pure functions. */

export interface HistoryEvent {
  id: string;
  /** "2026-12-20 15:12", local time. */
  ts: string;
  /** The area: Purchases, Sales, Shipping, Bookkeeping, … */
  cat: string;
  /** A partner, or CARDLOT for what the app did by itself. */
  who: string;
  text: string;
}

export interface HistoryFilter {
  who: string;
  area: string;
  q: string;
}

export function filterHistory(events: HistoryEvent[], filter: HistoryFilter): HistoryEvent[] {
  const words = filter.q.trim().toLowerCase();
  return events.filter(
    (event) =>
      (filter.who === "All" || event.who === filter.who) &&
      (filter.area === "All" || event.cat === filter.area) &&
      (!words || `${event.who} ${event.cat} ${event.text}`.toLowerCase().includes(words)),
  );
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
