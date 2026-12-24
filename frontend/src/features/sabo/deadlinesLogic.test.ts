import { describe, expect, it } from "vitest";
import type { SavedEvent, ShownDate } from "../calendar/calendarApi";
import { BLANK_FORM } from "../calendar/events";
import { deadlinesAround, onList, stepsFor } from "./deadlinesLogic";

const today = new Date(2026, 11, 23);
const event = (title: string, start: number, more: Partial<SavedEvent> = {}): SavedEvent => ({
  ...BLANK_FORM,
  type: "dead",
  title,
  start,
  ...more,
});

describe("deadlinesAround", () => {
  it("keeps 14 days back to 60 days ahead, soonest first, and only deadline types", () => {
    const events = [
      event("Last day", 20270221),
      event("Too far", 20270222),
      event("Oldest", 20261209),
      event("Too old", 20261208),
      event("Today", 20261223),
      event("A show", 20261224, { type: "show" }),
    ];
    expect(deadlinesAround(events, [], today).map((d) => [d.title, d.past])).toEqual([
      ["Oldest", true],
      ["Today", false],
      ["Last day", false],
    ]);
  });

  it("lists each repeat, skipping a month without that day", () => {
    const monthly = event("Month end filing", 20261231, { type: "tax", rep: "monthly" });
    // February 2027 has no 31st, the same as the calendar shows it.
    expect(deadlinesAround([monthly], [], today).map((d) => d.date)).toEqual(["2026-12-31", "2027-01-31"]);
  });

  it("lists a paper once when the calendar holds it too", () => {
    const paper: ShownDate = { ...event("Test licence expires", 20270110, { type: "renew" }), from: "Documents" };
    const typed = event("test licence expires", 20270110, { type: "renew" });
    expect(deadlinesAround([typed], [paper], today)).toHaveLength(1);
  });
});

describe("onList", () => {
  it("matches the same text and due date only", () => {
    const [{ text }] = stepsFor({ title: "Test filing", type: "tax", date: "2027-01-10", past: false });
    const list = [{ id: 1, text, from: "", fromNote: false, due: "2027-01-10", isDone: true }];
    expect(text).toContain("Test filing");
    expect(onList(list, text, "2027-01-10")).toBe(true);
    expect(onList(list, text, "2027-02-10")).toBe(false);
  });
});
