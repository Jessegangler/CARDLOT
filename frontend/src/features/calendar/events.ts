/** Calendar events: when they happen, and turning the Add event form into an event and back. Pure functions. */

export type Repeat = "none" | "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";

/** A day as one number, 20261231 for December 31, 2026, so days compare with < and >. */
export type DayKey = number;

/** `username` is empty for everyone. */
export interface Reminder {
  username: string;
  minutes_before: number;
}

export interface EventForm {
  title: string;
  type: string;
  time: string;
  end: string;
  allDay: boolean;
  rep: Repeat;
  /** Weekdays it repeats on, 0 for Sunday. Weekly and every 2 weeks only. */
  days: number[];
  stop: "never" | "date" | "count";
  /** yyyy-mm-dd, when stop is "date". */
  stopDate: string;
  /** As typed, when stop is "count". */
  stopCount: string;
  location: string;
  notes: string;
  reminders: Reminder[];
}

export interface CalendarEvent extends EventForm {
  start: DayKey;
}

export const BLANK_FORM: EventForm = {
  title: "",
  type: "meet",
  time: "",
  end: "",
  allDay: false,
  rep: "none",
  days: [],
  stop: "never",
  stopDate: "",
  stopCount: "",
  location: "",
  notes: "",
  reminders: [],
};

/** `month` counts from 0, as in Date. */
export function dayKey(year: number, month: number, day: number): DayKey {
  return year * 10000 + (month + 1) * 100 + day;
}

function dateOf(key: DayKey): Date {
  return new Date(Math.floor(key / 10000), (Math.floor(key / 100) % 100) - 1, key % 100);
}

function keyOf(date: Date): DayKey {
  return dayKey(date.getFullYear(), date.getMonth(), date.getDate());
}

function onPattern(event: CalendarEvent, day: DayKey): boolean {
  if (day < event.start) return false;
  if (event.rep === "none") return day === event.start;
  const date = dateOf(day);
  const start = dateOf(event.start);
  if (event.rep === "weekly") return event.days.includes(date.getDay());
  if (event.rep === "biweekly") {
    const daysApart = Math.round((date.getTime() - start.getTime()) / 86_400_000);
    return event.days.includes(date.getDay()) && Math.floor(daysApart / 7) % 2 === 0;
  }
  if (date.getDate() !== start.getDate()) return false;
  const monthsApart = date.getMonth() - start.getMonth() + 12;
  if (event.rep === "quarterly") return monthsApart % 3 === 0;
  return event.rep === "monthly" || monthsApart % 12 === 0;
}

/** Whether the event has already happened as many times as it should before `day`. */
function usedUp(event: CalendarEvent, day: DayKey): boolean {
  const times = Number(event.stopCount);
  let seen = 0;
  for (const date = dateOf(event.start); keyOf(date) < day; date.setDate(date.getDate() + 1)) {
    if (onPattern(event, keyOf(date)) && ++seen >= times) return true;
  }
  return false;
}

export function happensOn(event: CalendarEvent, day: DayKey): boolean {
  if (!onPattern(event, day)) return false;
  if (event.rep === "none" || event.stop === "never") return true;
  if (event.stop === "date") return day <= Number(event.stopDate.replaceAll("-", ""));
  return !usedUp(event, day);
}

/** What stops the form from being saved, in words, or "" when it is ready. */
export function formProblem(form: EventForm, start: DayKey): string {
  if (!form.title.trim()) return "Give the event a name.";
  if (!form.allDay && [form.time, form.end].some((typed) => clockOf(typed) === null)) {
    return "Type times like 7:00 PM.";
  }
  if (form.rep === "none") return "";
  if (form.stop === "date") {
    if (!form.stopDate) return "Pick the date it stops repeating.";
    if (Number(form.stopDate.replaceAll("-", "")) < start) return "It can't stop repeating before it starts.";
  }
  if (form.stop === "count" && !/^[1-9]\d{0,2}$/.test(form.stopCount.trim())) {
    return "Type how many times it happens, from 1 to 999.";
  }
  return "";
}

/** A typed time as the server keeps it: "7:00 PM", "7pm" and "19:00" are "19:00". Null when it isn't a time. */
export function clockOf(typed: string): string | null {
  const text = typed.trim();
  if (!text) return "";
  const parts = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m\.?)?$/i.exec(text);
  if (!parts || (!parts[2] && !parts[3])) return null; // "7" alone could be morning or evening
  const [hour, minutes] = [Number(parts[1]), Number(parts[2] ?? 0)];
  const half = parts[3]?.toLowerCase();
  if (minutes > 59 || hour > (half ? 12 : 23) || (half && hour < 1)) return null;
  const hours = half ? (hour % 12) + (half === "p" ? 12 : 0) : hour;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** The server's "19:00" as people read it: "7:00 PM". */
export function clockWords(clock: string): string {
  if (!clock) return "";
  const [hours, minutes] = clock.split(":");
  return `${Number(hours) % 12 || 12}:${minutes} ${Number(hours) < 12 ? "AM" : "PM"}`;
}

export function timeText(event: Pick<EventForm, "allDay" | "time" | "end">): string {
  const [time, end] = [event.time.trim(), event.end.trim()];
  if (event.allDay || (!time && !end)) return "All day";
  if (!time) return `Until ${end}`;
  return end ? `${time} to ${end}` : time;
}
