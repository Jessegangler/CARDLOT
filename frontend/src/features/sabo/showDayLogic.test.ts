import { describe, expect, it } from "vitest";
import type { SavedEvent } from "../calendar/calendarApi";
import { BLANK_FORM } from "../calendar/events";
import { addedTo, closeShows, daysAhead, draftsFor, nextShow } from "./showDayLogic";

const event = (title: string, start: number, more: Partial<SavedEvent> = {}): SavedEvent => ({
  ...BLANK_FORM,
  type: "show",
  title,
  start,
  ...more,
});

const TEAM = ["Ann", "Bo"];
const SHOW = { name: "TEST show", day: "2027-01-31", eventId: 7 };
const JOBS = [
  { id: 1, job: "Pack", owner: "Ann", due_after: -2 },
  { id: 2, job: "Deposit", owner: "Gone", due_after: 1 },
];

describe("show day planner", () => {
  it("takes shows today and tomorrow, repeats included, and otherwise finds the next one", () => {
    const events = [
      event("Weekly", 20261224, { rep: "weekly", days: [4] }), // Thursdays
      event("Once", 20270101),
      event("Not a show", 20261231, { type: "meet" }),
    ];
    expect(closeShows(events, "2026-12-31", 1)).toEqual([
      { name: "Weekly", day: "2026-12-31" },
      { name: "Once", day: "2027-01-01" },
    ]);
    expect(closeShows(events, "2027-01-02", 5)).toEqual([{ name: "Weekly", day: "2027-01-07" }]);
    expect(closeShows(events, "2027-01-02", 1)).toEqual([]);
    expect(nextShow(events, "2027-01-02")).toEqual({ name: "Weekly", day: "2027-01-07" });
    expect(nextShow([event("Past", 20260101)], "2027-01-02")).toBeNull();
  });

  it("dates jobs before and after the show, and puts nobody in the place of someone who left", () => {
    expect(draftsFor(SHOW, JOBS, TEAM).map((draft) => [draft.owner, draft.due])).toEqual([
      ["Ann", "2027-01-29"],
      ["", "2027-02-01"],
    ]);
    expect([daysAhead(JOBS), daysAhead([]), daysAhead([JOBS[1]])]).toEqual([3, 1, 1]);
  });

  it("knows a to-do is added, also after the job was renamed or given to someone else", () => {
    const [draft] = draftsFor(SHOW, JOBS, TEAM);
    const older = { id: 1, text: draft.text, due: draft.due, from: "", fromNote: false, isDone: true };
    const task = { ...older, madeFor: draft.key, text: "Renamed", due: "2027-01-20" };
    expect(addedTo(draft, { Ann: [], Bo: [task] })).toBe("Bo");
    expect(addedTo(draft, { Ann: [older] })).toBe("Ann");
    expect(addedTo(draft, { Ann: [{ ...older, due: "2028-01-29" }] })).toBeUndefined();
    expect(addedTo(draft, { Ann: [{ ...task, madeFor: "show job 1, event 7, 2028-01-31" }] })).toBeUndefined();
  });
});
