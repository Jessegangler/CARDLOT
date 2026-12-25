// The business calendar on the server: backend/cardlot/routes/calendar.py (#150). Every partner sees every event.
// The screen keeps its own shape (events.ts); these turn it into the server's fields and back.

import { deleteJson, getJson, patchJson, postJson } from "../../lib/apiClient";
import { can } from "../../lib/whoIsIn";
import { BLANK_FORM, clockOf, clockWords, type CalendarEvent, type Reminder, type Repeat } from "./events";
import { loadExpiring } from "../operations/documents/documentsApi";

export interface ServerEvent {
  id?: number;
  title: string;
  type: string;
  start_date: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
  repeat: Repeat;
  weekdays: number[];
  stop: "never" | "date" | "count";
  stop_date: string | null;
  stop_count: number | null;
  location: string;
  notes: string;
  reminders: Reminder[];
}

/** An event as the screen keeps it, with the server's number once it is saved. */
export type SavedEvent = CalendarEvent & { id?: number };

/** A date kept somewhere else in CARDLOT. The calendar only shows it. */
export type ShownDate = CalendarEvent & { from: string };

const pad = (n: number) => String(n).padStart(2, "0");

export function dateOfKey(key: number): string {
  return `${Math.floor(key / 10000)}-${pad(Math.floor(key / 100) % 100)}-${pad(key % 100)}`;
}

export function keyOfDate(text: string): number {
  return Number(text.replaceAll("-", ""));
}

export function toServer(event: CalendarEvent): ServerEvent {
  const repeats = event.rep !== "none";
  return {
    title: event.title.trim(),
    type: event.type,
    start_date: dateOfKey(event.start),
    start_time: event.allDay ? "" : (clockOf(event.time) ?? event.time),
    end_time: event.allDay ? "" : (clockOf(event.end) ?? event.end),
    all_day: event.allDay,
    repeat: event.rep,
    weekdays: event.rep === "weekly" || event.rep === "biweekly" ? event.days : [],
    stop: repeats ? event.stop : "never",
    stop_date: repeats && event.stop === "date" ? event.stopDate : null,
    stop_count: repeats && event.stop === "count" ? Number(event.stopCount) : null,
    location: event.location,
    notes: event.notes,
    reminders: event.reminders,
  };
}

export function fromServer(row: ServerEvent): SavedEvent {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    start: keyOfDate(row.start_date),
    time: clockWords(row.start_time),
    end: clockWords(row.end_time),
    allDay: row.all_day,
    rep: row.repeat,
    days: row.weekdays,
    stop: row.stop,
    stopDate: row.stop_date ?? "",
    stopCount: row.stop_count === null ? "" : String(row.stop_count),
    location: row.location,
    notes: row.notes,
    reminders: row.reminders,
  };
}

const URL = "/api/calendar/events";

export async function loadEvents(): Promise<SavedEvent[]> {
  return (await getJson<ServerEvent[]>(URL)).map(fromServer);
}

/** The days papers in Documents expire (#234). They are changed there, and saved only there. */
export async function loadPaperDates(): Promise<ShownDate[]> {
  if (!can("tax_documents")) return [];
  return (await loadExpiring()).flatMap((paper) =>
    paper.expires_on
      ? [
          {
            ...BLANK_FORM,
            title: `${paper.name} expires`,
            type: "renew",
            start: keyOfDate(paper.expires_on),
            allDay: true,
            from: "Documents",
          },
        ]
      : [],
  );
}

/** Adds the event, or changes it when it already has a number. */
export async function saveEvent(event: SavedEvent): Promise<SavedEvent> {
  const body = toServer(event);
  const saved = event.id
    ? await patchJson<ServerEvent>(`${URL}/${event.id}`, body)
    : await postJson<ServerEvent>(URL, body);
  return fromServer(saved);
}

/** The whole series. */
export function dropEvent(id: number): Promise<{ deleted: boolean }> {
  return deleteJson<{ deleted: boolean }>(`${URL}/${id}`);
}

/** A card show or Whatnot stream with its day (backend/cardlot/services/calendar_shows.py). */
export interface CalendarShow {
  type: "show" | "stream";
  id: number;
  name: string;
  place: string;
  day: string;
  state: "planned" | "open" | "done";
  /** The calendar event it belongs to on that day. Null when it was made in Events. */
  calendar_event_id: number | null;
}

export const loadCalendarShows = () => getJson<CalendarShow[]>("/api/calendar/shows");

/** The card show of an event on that day, made filled in if there is none yet. Its own page starts it. */
export async function showOfEvent(eventId: number, day: string): Promise<number> {
  return (await postJson<{ show_id: number }>(`${URL}/${eventId}/show`, { day })).show_id;
}
