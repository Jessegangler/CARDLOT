import { describe, expect, it } from "vitest";
import { QUICK_RANGES, quickRange, quickRangeName, RANGE_LAYOUTS } from "./reportDates";

const MAY_10 = new Date(2027, 4, 10);

describe("quick dates", () => {
  it.each([
    ["This month", "2027-05-01", "2027-05-31"],
    ["This quarter", "2027-04-01", "2027-06-30"],
    ["This year", "2027-01-01", "2027-12-31"],
    ["Last month", "2027-04-01", "2027-04-30"],
    ["Last quarter", "2027-01-01", "2027-03-31"],
    ["Last year", "2026-01-01", "2026-12-31"],
    ["Month to date", "2027-05-01", "2027-05-10"],
    ["Quarter to date", "2027-04-01", "2027-05-10"],
    ["Year to date", "2027-01-01", "2027-05-10"],
  ])("%s", (label, from, to) => {
    expect(quickRange(label, MAY_10)).toEqual({ from, to });
    expect(quickRangeName({ from, to }, MAY_10)).toBe(label);
  });

  it("ends last quarter in the year before when this is the first quarter", () => {
    expect(quickRange("Last quarter", new Date(2027, 1, 10))).toEqual({ from: "2026-10-01", to: "2026-12-31" });
  });

  it("covers every quick date above", () => expect(QUICK_RANGES).toHaveLength(9));

  it("has no name for dates typed by hand", () => {
    expect(quickRangeName({ from: "2027-01-03", to: "2027-05-10" }, MAY_10)).toBe("");
  });

  it("shows this year by month as this month beside the ones before it", () => {
    const layout = RANGE_LAYOUTS.find((item) => item.label === "This year by month");
    expect(layout?.comparison(MAY_10)).toEqual({ periods: 4, by: "month" });
  });
});
