/** Sabo's show day planner: which card shows are close, and the to-dos drafted for each. Pure functions. */

import { dateOfKey, keyOfDate, type SavedEvent } from "../calendar/calendarApi";
import { happensOn } from "../calendar/events";
import type { HomeTask } from "../home/todosApi";
import { addDays } from "../performance/dateRange";
import type { ShowJob } from "./showJobsApi";

/** How far ahead to look for the next show: one that repeats yearly is still found. */
const DAYS_LOOKED_AHEAD = 366;

export interface Show {
  name: string;
  /** yyyy-mm-dd */
  day: string;
  eventId?: number;
}

export interface Draft {
  /** The job, show and day it is for: the server adds one to-do for it, whatever is renamed later. */
  key: string;
  /** "" until someone is picked. */
  owner: string;
  /** The job's usual person, when they can't be picked any more. */
  gone?: string;
  text: string;
  due: string;
}

function showsOn(events: SavedEvent[], day: string): Show[] {
  return events
    .filter((event) => event.type === "show" && happensOn(event, keyOfDate(day)))
    .map((event) => ({ name: event.title.trim(), day, eventId: event.id }));
}

/** How many days ahead a show is planned for: tomorrow's, or sooner when a job is due before the show. */
export function daysAhead(jobs: ShowJob[]): number {
  return 1 + Math.max(0, ...jobs.map((job) => -job.due_after));
}

/** The shows from today until `ahead` days from now; two events with one name on one day count once. */
export function closeShows(events: SavedEvent[], today: string, ahead: number): Show[] {
  const days = Array.from({ length: ahead + 1 }, (_, after) => addDays(today, after));
  const shows = days.flatMap((day) => showsOn(events, day));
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

/** The show's name is in the text, so the to-dos of two shows stay apart. Someone who is not in `team` any more isn't
 * suggested, and nobody else is put in their place. */
export function draftsFor(show: Show, jobs: ShowJob[], team: readonly string[]): Draft[] {
  return jobs.map(({ id, owner, job, due_after }) => ({
    key: `show job ${id}, event ${show.eventId}, ${show.day}`,
    owner: team.includes(owner) ? owner : "",
    ...(owner && !team.includes(owner) ? { gone: owner } : {}),
    text: `${job} (${show.name})`,
    due: addDays(show.day, due_after),
  }));
}

/** Whose list the to-do is on already, crossed off or not. Deleted ones aren't in the lists. One from before to-dos
 * kept their key is known by its words and day. */
export function addedTo(draft: Draft, lists: Record<string, HomeTask[]>): string | undefined {
  const isThis = (task: HomeTask) =>
    task.madeFor ? task.madeFor === draft.key : task.text === draft.text && task.due === draft.due;
  return Object.keys(lists).find((owner) => lists[owner].some(isThis));
}
