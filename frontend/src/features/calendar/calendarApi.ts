// The business calendar on the server: backend/cardlot/routes/calendar.py (#150). Every partner sees every event.
// The screen keeps its own shape (events.ts); these turn it into the server's fields and back.

import { deleteJson, getJson, patchJson, postJson } from "../../lib/apiClient";
import { BLANK_FORM, type CalendarEvent, type Repeat } from "./events";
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
  reminders: { username: string; minutes_before: number }[];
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
    start_time: event.allDay ? "" : event.time,
    end_time: event.allDay ? "" : event.end,
    all_day: event.allDay,
    repeat: event.rep,
    weekdays: event.rep === "weekly" || event.rep === "biweekly" ? event.days : [],
    stop: repeats ? event.stop : "never",
    stop_date: repeats && event.stop === "date" ? event.stopDate : null,
    stop_count: repeats && event.stop === "count" ? Number(event.stopCount) : null,
    location: event.location,
    notes: event.notes,
    reminders: [],
  };
}

export function fromServer(row: ServerEvent): SavedEvent {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    start: keyOfDate(row.start_date),
    time: row.start_time,
    end: row.end_time,
    allDay: row.all_day,
    rep: row.repeat,
    days: row.weekdays,
    stop: row.stop,
    stopDate: row.stop_date ?? "",
    stopCount: row.stop_count === null ? "" : String(row.stop_count),
    location: row.location,
    notes: row.notes,
  };
}

const URL = "/api/calendar/events";

export async function loadEvents(): Promise<SavedEvent[]> {
  return (await getJson<ServerEvent[]>(URL)).map(fromServer);
}

/** The days papers in Documents expire (#234). They are changed there, and saved only there. */
export async function loadPaperDates(): Promise<ShownDate[]> {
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
