// The Deadlines list on Sabo's Operations: which calendar dates are coming, and the to-do steps for each. Pure functions.
// Every date comes from the partners' own calendar and papers. CARDLOT states no due date or tax rule of its own.

import { dateOfKey, type SavedEvent, type ShownDate } from "../calendar/calendarApi";
import { dayKey, happensOn } from "../calendar/events";
import type { HomeTask } from "../home/todosApi";

export const DAYS_AHEAD = 60;
export const DAYS_BACK = 14;
/** The longest to-do the server takes. */
const LONGEST_TODO = 500;

const STEPS = {
  tax: [
    "Gather the numbers and records",
    "Check what has to be filed or paid",
    "File or pay, and save the confirmation",
  ],
  renew: ["Find the current paper or account", "Renew it, or decide not to", "Save the new copy in company files"],
  dead: ["Check what has to be ready", "Do it, or hand it to a partner", "Confirm it is finished"],
};
type DeadlineType = keyof typeof STEPS;

export interface Deadline {
  title: string;
  type: DeadlineType;
  /** yyyy-mm-dd */
  date: string;
  /** Its date is behind us. Whether it was done isn't known. */
  past: boolean;
}

const isDeadlineType = (type: string): type is DeadlineType => type in STEPS;

/** Soonest first, from DAYS_BACK days ago to DAYS_AHEAD days from `today`, every repeat included. A date that is
 * both on the calendar and on a paper in Documents, under the same name, is listed once. */
export function deadlinesAround(events: SavedEvent[], paperDates: ShownDate[], today: Date): Deadline[] {
  const found = new Map<string, Deadline>();
  for (let offset = -DAYS_BACK; offset <= DAYS_AHEAD; offset++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const key = dayKey(day.getFullYear(), day.getMonth(), day.getDate());
    for (const event of [...events, ...paperDates]) {
      const { type } = event;
      if (!isDeadlineType(type) || !happensOn(event, key)) continue;
      const title = event.title.trim();
      const date = dateOfKey(key);
      found.set(`${date} ${title.toLowerCase()}`, { title, type, date, past: offset < 0 });
    }
  }
  return [...found.values()];
}

/** The to-do texts for a deadline, each naming it. */
export function stepsFor(deadline: Deadline): { step: string; text: string }[] {
  return STEPS[deadline.type].map((step) => ({
    step,
    text: `${deadline.title}: ${step}`.slice(0, LONGEST_TODO).trim(),
  }));
}

/** Whether that to-do is already on the list, done or not. `list` holds only to-dos that aren't deleted. */
export function onList(list: HomeTask[], text: string, date: string): boolean {
  return list.some((task) => task.text === text && task.due === date);
}
