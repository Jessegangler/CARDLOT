import { describe, expect, it } from "vitest";
import {
  fillFromRepeat,
  findRepeatLeg,
  groupByMonth,
  legFromDraft,
  legProblems,
  mileageCents,
  mileageRequest,
  monthEnd,
  parseMiles,
  rateFor,
  returnLeg,
  untypedFields,
  type LegDraft,
} from "./mileageLogic";

const draft: LegDraft = {
  date: "2026-12-13",
  driver: "lucas",
  category: "Card show",
  event: "Saginaw card show",
  from: "Meeting place (Lucas's)",
  to: "Saginaw Civic Center",
  miles: "32.4",
  milesSource: "Google Maps",
  parking: "$5",
  tolls: "",
  purpose: "Buying cards at the show",
};

describe("mileage", () => {
  it("uses the IRS rate for the trip's date", () => {
    expect(rateFor("2025-12-31")).toBe(700);
    expect(rateFor("2026-03-01")).toBe(725);
    expect(rateFor("2026-07-01")).toBe(760);
  });

  it("works out miles × rate rounded half up, like the server", () => {
    expect(mileageCents({ date: "2026-12-13", tenths: 324 })).toBe(2462); // 32.4 × 76 = 2462.4
    expect(mileageCents({ date: "2026-03-01", tenths: 10 })).toBe(73); // 1.0 × 72.5 = 72.5 → 73
  });

  it("reads miles to one decimal place only", () => {
    expect(parseMiles("32.4")).toBe(324);
    expect(parseMiles("12")).toBe(120);
    expect(parseMiles("3.25")).toBeNull();
    expect(parseMiles("abc")).toBeNull();
  });

  it("asks for the places, miles and a purpose", () => {
    expect(legProblems(draft)).toEqual([]);
    expect(legProblems({ ...draft, miles: "", purpose: " " })).toHaveLength(2);
  });

  it("fills the way back with from and to swapped", () => {
    const back = returnLeg(draft);
    expect([back.from, back.to, back.miles, back.parking]).toEqual([draft.to, draft.from, "32.4", ""]);
  });

  it("finds the newest leg on the same route, whatever order the legs were logged in", () => {
    const newest = legFromDraft({ ...draft, date: "2026-12-13", miles: "33.1" }, "newest");
    const older = legFromDraft({ ...draft, date: "2026-11-02" }, "older");
    expect(findRepeatLeg([newest, older], draft.from, draft.to)?.id).toBe("newest");
    expect(findRepeatLeg([newest, older], " meeting place  (LUCAS'S)", "saginaw civic center ")?.id).toBe("newest");
  });

  it("uses the same direction first, then the way back, and nothing for a new or unfinished route", () => {
    const out = legFromDraft({ ...draft, date: "2026-11-02" }, "out");
    const back = legFromDraft({ ...returnLeg(draft), miles: "34" }, "back");
    expect(findRepeatLeg([out, back], draft.from, draft.to)?.id).toBe("out");
    expect(findRepeatLeg([back], draft.from, draft.to)?.id).toBe("back");
    expect(findRepeatLeg([out], draft.from, "Saginaw")).toBeNull();
    expect(findRepeatLeg([out], draft.from, " ")).toBeNull();
  });

  it("fills only what wasn't typed, and never parking or tolls", () => {
    const blank: LegDraft = { ...draft, event: "", miles: "", parking: "", purpose: "" };
    const started = { ...blank, purpose: "Selling at a table" };
    const fields = untypedFields(started, new Set(["purpose", "event"] as const));
    const filled = fillFromRepeat(started, fields, legFromDraft(draft, "a"), blank);
    expect(filled).toMatchObject({ miles: "32.4", event: draft.event, purpose: "Selling at a table", parking: "" });
    expect(fillFromRepeat(filled, fields, null, blank)).toMatchObject({ miles: "", event: "" });
  });

  it("groups by month and driver and builds the monthly post", () => {
    const legs = [
      legFromDraft(draft, "a"),
      legFromDraft(returnLeg(draft), "b"),
      legFromDraft({ ...draft, driver: "jaren", date: "2026-11-02" }, "c"),
    ];
    const groups = groupByMonth(legs);
    expect(groups.map((group) => `${group.month} ${group.driver} ${group.tenths}`)).toEqual([
      "2026-12 lucas 648",
      "2026-11 jaren 324",
    ]);
    expect(groups[0].cents).toBe(2462 * 2 + 500);
    const body = mileageRequest(groups[0]);
    expect(body.entry_date).toBe("2026-12-31");
    expect(body.partner).toBe("lucas");
    expect(body.trips[0]).toMatchObject({ miles: "32.4", rate_cents_per_mile: "76", parking_cents: 500 });
  });

  it("knows the last day of each month", () => {
    expect(monthEnd("2026-02")).toBe("2026-02-28");
    expect(monthEnd("2028-02")).toBe("2028-02-29");
  });
});
