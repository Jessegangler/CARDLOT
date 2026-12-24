import { describe, expect, it } from "vitest";
import type { SavedEvent } from "../calendar/calendarApi";
import { BLANK_FORM } from "../calendar/events";
import { closeShows, draftsFor, isAdded, nextShow } from "./showDayLogic";

const event = (title: string, start: number, more: Partial<SavedEvent> = {}): SavedEvent => ({
  ...BLANK_FORM,
  type: "show",
  title,
  start,
  ...more,
});

describe("show day planner", () => {
  it("takes shows today and tomorrow, repeats included, and otherwise finds the next one", () => {
    const events = [
      event("Weekly", 20261224, { rep: "weekly", days: [4] }), // Thursdays
      event("Once", 20270101),
      event("Not a show", 20261231, { type: "meet" }),
    ];
    expect(closeShows(events, "2026-12-31")).toEqual([
      { name: "Weekly", day: "2026-12-31" },
      { name: "Once", day: "2027-01-01" },
    ]);
    expect(closeShows(events, "2027-01-02")).toEqual([]);
    expect(nextShow(events, "2027-01-02")).toEqual({ name: "Weekly", day: "2027-01-07" });
    expect(nextShow([event("Past", 20260101)], "2027-01-02")).toBeNull();
  });

  it("dates the after-show jobs the next day, across a month's end", () => {
    const drafts = draftsFor({ name: "TEST show", day: "2027-01-31" });
    expect(drafts.map((draft) => [draft.owner, draft.due])).toEqual([
      ["Lucas", "2027-01-31"],
      ["Lucas", "2027-01-31"],
      ["Jaren", "2027-01-31"],
      ["Jesse", "2027-02-01"],
      ["Jesse", "2027-02-01"],
    ]);
  });

  it("knows a to-do is added only for the same owner, text and due date", () => {
    const [draft] = draftsFor({ name: "TEST show", day: "2027-01-31" });
    const task = { id: 1, text: draft.text, due: draft.due, from: "", fromNote: false, isDone: true };
    expect(isAdded(draft, { Lucas: [task] })).toBe(true);
    expect(isAdded(draft, { Jesse: [task] })).toBe(false);
    expect(isAdded(draft, { Lucas: [{ ...task, due: "2027-02-07" }] })).toBe(false);
    expect(isAdded(draft, { Lucas: [{ ...task, text: "Get the cash box ready (Other)" }] })).toBe(false);
  });
});
