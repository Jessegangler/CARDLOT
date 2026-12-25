// Who has a board on Home, and what every part of Home may expect of them. The contract is in docs/home-layout.md.

import type { Item } from "../../app/types";
import { boardId, currentOwners, ownerColor } from "../../lib/owners";
import type { Score } from "../operations/track/trackApi";

export interface TeamMember {
  /** What their to-dos and notes are saved under. Never shown, so it stays when the name changes. */
  id: string;
  name: string;
  color: string;
}

/** One person's board, as the view model (homeVals) hands it to the components. */
export interface HomeMember extends TeamMember {
  isYou: boolean;
  youTag: string;
  /** Open to-dos. */
  count: number;
  tasks: Item[];
  notes: Item[];
  canOpenRecap: boolean;
  // The handlers and wording for this board.
  [handler: string]: Item;
}

/** The only place Home gets its people from. */
export function homeTeam(): TeamMember[] {
  return currentOwners().map((owner) => {
    const id = boardId(owner);
    return { id, name: owner.name, color: ownerColor(id) ?? "" };
  });
}

/** The most boards Home shows whole, one under the other. A bigger team gets tabs. */
export const MOST_OPEN_BOARDS = 4;

/** Your own board, and everyone else's. Without someone picked (sign-in off) every board is someone else's. */
export function splitTeam(members: HomeMember[]) {
  return { mine: members.find((member) => member.isYou), others: members.filter((member) => !member.isYou) };
}

/** What needs doing first: a date still to be picked, then by day, then without a day. Crossed off comes last, and only
 * today's, so a list doesn't grow for ever. */
export function todayTasks(tasks: Item[]): Item[] {
  const place = (task: Item) => (task.isDone ? "3" : task.askDue ? "0" : task.due ? `1${task.due}` : "2");
  return tasks
    .filter((task) => !task.isDone || task.doneToday)
    .sort((one, other) => place(one).localeCompare(place(other)));
}

/** "7 on time or early · 1 late · 0 missed": this month's due dates, in words. */
export const scoreWords = (score: Score) =>
  `${score.early + score.on_time} on time or early · ${score.late} late · ${score.missed} missed`;
