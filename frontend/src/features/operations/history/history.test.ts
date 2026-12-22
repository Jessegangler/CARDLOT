import { describe, expect, it } from "vitest";
import { areaInfo, linkFor } from "./historyLinks";
import { dayHeading, filterHistory, groupEvents, type HistoryEvent } from "./historyLogic";

const events: HistoryEvent[] = [
  { id: "1", ts: "2026-12-20 15:12", cat: "Sales", who: "Jaren", text: "Sold CL-000451 Wemby for $185" },
  { id: "2", ts: "2026-12-20 09:00", cat: "Shipping", who: "Jaren", text: "Shipped the Wemby" },
  { id: "3", ts: "2026-12-14 16:12", cat: "Bookkeeping", who: "Jesse", text: "Reconciled the bank account" },
];

describe("business history", () => {
  it("sends each kind of event to its page", () => {
    expect(linkFor("Shipping", "Shipped CL-000451")).toEqual({ screen: "inventory", tab: "sales" });
    expect(linkFor("Sales", "Sold CL-000451")).toEqual({ screen: "inventory", tab: "db", card: "CL-000451" });
    expect(linkFor("Mileage", "x")).toEqual({ screen: "ops", ops: "miles" });
    expect(areaInfo("Nope").opens).toBe("Home");
  });

  it("filters by person, area and words", () => {
    expect(filterHistory(events, { who: "Jaren", area: "All", q: "" })).toHaveLength(2);
    expect(filterHistory(events, { who: "All", area: "Bookkeeping", q: "" })).toHaveLength(1);
    expect(filterHistory(events, { who: "All", area: "All", q: "wemby" })).toHaveLength(2);
  });

  it("names the day", () => {
    expect(dayHeading("2026-12-14 16:12")).toBe("Monday, Dec 14, 2026");
  });
});

describe("grouping", () => {
  const listing = (id: string, ts: string) => ({
    id,
    ts,
    cat: "Listings",
    who: "Lucas",
    text: `Listed CL-00000${id} on eBay`,
  });

  it("puts one person's repeats of one step within the hour on one line", () => {
    const groups = groupEvents([
      listing("1", "2026-12-20 10:00"),
      listing("2", "2026-12-20 10:20"),
      listing("3", "2026-12-20 10:55"),
      { id: "4", ts: "2026-12-20 10:30", cat: "Shipping", who: "Jaren", text: "Shipped order 2049" },
    ]);
    expect(groups.map((group) => `${group.who}: ${group.text}`)).toEqual([
      "Lucas: Listed 3 cards",
      "Jaren: Shipped order 2049",
    ]);
    expect(groups[0].ts).toBe("2026-12-20 10:55");
  });

  it("starts a new line after a gap of more than an hour, or for someone else", () => {
    const groups = groupEvents([
      listing("1", "2026-12-20 08:00"),
      listing("2", "2026-12-20 10:00"),
      { ...listing("3", "2026-12-20 10:05"), who: "Jaren" },
    ]);
    expect(groups).toHaveLength(3);
  });
});
