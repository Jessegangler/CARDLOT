/** Sabo's show day planner: which card shows are close, and the to-dos drafted for each. Pure functions. */

import { dateOfKey, keyOfDate, type SavedEvent } from "../calendar/calendarApi";
import { happensOn } from "../calendar/events";
import type { HomeTask } from "../home/todosApi";
import { addDays } from "../performance/dateRange";

/** How far ahead to look for the next show: one that repeats yearly is still found. */
const DAYS_LOOKED_AHEAD = 366;

export interface Show {
  name: string;
  /** yyyy-mm-dd */
  day: string;
}

export interface Draft {
  owner: string;
  text: string;
  due: string;
}

/** `dueAfter` is in days after the show: cash and mileage can only be done once it is over. */
const SHOW_JOBS = [
  { owner: "Lucas", job: "Print and check the run sheet", dueAfter: 0 },
  { owner: "Lucas", job: "Get the cash box ready", dueAfter: 0 },
  { owner: "Jaren", job: "Ship what's been sold before leaving", dueAfter: 0 },
  { owner: "Jesse", job: "Deposit the show's cash", dueAfter: 1 },
  { owner: "Jesse", job: "Check the drive is in the mileage log", dueAfter: 1 },
];

function showsOn(events: SavedEvent[], day: string): Show[] {
  return events
    .filter((event) => event.type === "show" && happensOn(event, keyOfDate(day)))
    .map((event) => ({ name: event.title.trim(), day }));
}

/** The shows today and tomorrow; two events with one name on one day count once. */
export function closeShows(events: SavedEvent[], today: string): Show[] {
  const shows = [today, addDays(today, 1)].flatMap((day) => showsOn(events, day));
  return [...new Map(shows.map((show) => [`${show.day} ${show.name}`, show])).values()];
}

/** The first show after tomorrow, or null when none is planned. */
export function nextShow(events: SavedEvent[], today: string): Show | null {
  // Starting from the earliest show still to come saves walking the empty days before it.
  const starts = events.filter((event) => event.type === "show").map((event) => dateOfKey(event.start));
  const dayAfterTomorrow = addDays(today, 2);
  const earliest = starts.sort()[0];
  let day = earliest && earliest > dayAfterTomorrow ? earliest : dayAfterTomorrow;
  for (let looked = 0; starts.length && looked < DAYS_LOOKED_AHEAD; looked++, day = addDays(day, 1)) {
    const [show] = showsOn(events, day);
    if (show) return show;
  }
  return null;
}

/** The show's name is in the text, so the to-dos of two shows stay apart. */
export function draftsFor(show: Show): Draft[] {
  return SHOW_JOBS.map(({ owner, job, dueAfter }) => ({
    owner,
    text: `${job} (${show.name})`,
    due: addDays(show.day, dueAfter),
  }));
}

/** Whether the to-do is on its owner's list already, crossed off or not. Deleted ones aren't in the lists. */
export function isAdded(draft: Draft, lists: Record<string, HomeTask[]>): boolean {
  return (lists[draft.owner] ?? []).some((task) => task.text === draft.text && task.due === draft.due);
}
