import { describe, expect, it } from "vitest";
import { BLANK_FORM, type CalendarEvent, clockOf, formProblem, happensOn, timeText } from "./events";

const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
  ...BLANK_FORM,
  title: "Made-up stream",
  start: 20270107, // a Thursday
  ...over,
});
const daysIn = (over: Partial<CalendarEvent>, days: number[]) => days.filter((day) => happensOn(event(over), day));

describe("happensOn", () => {
  it("shows a one-time event on its own day only", () => {
    expect(daysIn({}, [20270106, 20270107, 20270108, 20280107])).toEqual([20270107]);
  });

  it("repeats weekly on the chosen weekdays, from the start", () => {
    const week = [20270105, 20270107, 20270112, 20270113, 20270114];
    expect(daysIn({ rep: "weekly", days: [2, 4] }, week)).toEqual([20270107, 20270112, 20270114]);
  });

  it("skips every second week from the start", () => {
    const tuesdaysAndThursdays = [20270107, 20270112, 20270114, 20270119, 20270121];
    expect(daysIn({ rep: "biweekly", days: [2, 4] }, tuesdaysAndThursdays)).toEqual([20270107, 20270112, 20270121]);
  });

  it("repeats monthly, quarterly and yearly on the same date", () => {
    const days = [20270207, 20270208, 20270407, 20280107];
    expect(daysIn({ rep: "monthly" }, days)).toEqual([20270207, 20270407, 20280107]);
    expect(daysIn({ rep: "quarterly" }, days)).toEqual([20270407, 20280107]);
    expect(daysIn({ rep: "yearly" }, days)).toEqual([20280107]);
  });

  it("stops on the chosen date, that day included", () => {
    const over = { rep: "weekly", stop: "date", stopDate: "2027-01-14" } as const;
    expect(daysIn({ ...over, days: [4] }, [20270107, 20270114, 20270121])).toEqual([20270107, 20270114]);
  });

  it("stops after the chosen number of times", () => {
    const over = { rep: "monthly", stop: "count", stopCount: "2" } as const;
    expect(daysIn(over, [20270107, 20270207, 20270307])).toEqual([20270107, 20270207]);
  });
});

describe("formProblem", () => {
  const form = { ...BLANK_FORM, title: "Show", rep: "weekly" as const };

  it("asks for what is missing", () => {
    expect(formProblem({ ...form, title: " " }, 20270107)).toMatch(/name/);
    expect(formProblem({ ...form, stop: "date" }, 20270107)).toMatch(/Pick the date/);
    expect(formProblem({ ...form, stop: "date", stopDate: "2027-01-06" }, 20270107)).toMatch(/before it starts/);
    expect(formProblem({ ...form, stop: "count", stopCount: "0" }, 20270107)).toMatch(/how many times/);
  });

  it("lets a complete form through", () => {
    expect(formProblem(form, 20270107)).toBe("");
    expect(formProblem({ ...form, stop: "count", stopCount: "10" }, 20270107)).toBe("");
  });
});

it("writes the times out", () => {
  expect(timeText({ allDay: false, time: "7:00 PM", end: "9:00 PM" })).toBe("7:00 PM to 9:00 PM");
  expect(timeText({ allDay: false, time: "7:00 PM", end: "" })).toBe("7:00 PM");
  expect(timeText({ allDay: true, time: "7:00 PM", end: "" })).toBe("All day");
});

it("reads typed times, and says no to what isn't one", () => {
  expect(["12:15 am", "12 PM", "7:05p.m.", "09:30", ""].map(clockOf)).toEqual(["00:15", "12:00", "19:05", "09:30", ""]);
  expect(["7", "13 PM", "7:60 PM", "soon"].map(clockOf)).toEqual([null, null, null, null]);
});
