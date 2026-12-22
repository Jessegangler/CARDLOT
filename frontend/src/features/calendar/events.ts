/** Calendar events: when they happen, and turning the Add event form into an event and back. Pure functions. */

export type Repeat = "none" | "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";

/** A day as one number, 20261231 for December 31, 2026, so days compare with < and >. */
export type DayKey = number;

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

export function timeText(event: Pick<EventForm, "allDay" | "time" | "end">): string {
  const [time, end] = [event.time.trim(), event.end.trim()];
  if (event.allDay || (!time && !end)) return "All day";
  if (!time) return `Until ${end}`;
  return end ? `${time} to ${end}` : time;
}
