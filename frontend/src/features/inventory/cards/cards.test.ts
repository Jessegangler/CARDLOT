import { describe, expect, it } from "vitest";
import { cardsPath, type CardRow } from "./cardsApi";
import { costLabel, daysInStock, nextSort, sortCards } from "./cardTableLogic";

const blank = {
  lot: "",
  purchase_date: null,
  listed_price_cents: null,
  listed_date: null,
  sport: "",
  assigned_to: "",
  location: "",
  times_shown: 0,
};
const rows: CardRow[] = [
  { ...blank, id: 1, serial: "CL-000003", description: "Wemby", status: "listed", cost_cents: 500, group_count: 1 },
  { ...blank, id: 2, serial: "CL-000001", description: "Skenes", status: "hold", cost_cents: 2500, group_count: 1 },
  {
    ...blank,
    id: 3,
    serial: "CL-000002",
    description: "Base commons",
    status: "hold",
    cost_cents: 1000,
    group_count: 40,
    purchase_date: "2026-12-01",
    listed_price_cents: 2000,
  },
];

describe("card database", () => {
  it("builds the query with a repeated status and the search", () => {
    expect(cardsPath({ statuses: ["hold", "listed"], search: " judge ", limit: 100 })).toBe(
      "/api/inventory/cards?status=hold&status=listed&search=judge&limit=100",
    );
    expect(cardsPath({ statuses: [], search: "", limit: 200 })).toBe("/api/inventory/cards?limit=200");
  });

  it("sorts by any column, ties by serial", () => {
    expect(sortCards(rows, { key: "cost_cents", ascending: false }).map((row) => row.id)).toEqual([2, 3, 1]);
    expect(sortCards(rows, { key: "status", ascending: true }).map((row) => row.id)).toEqual([2, 3, 1]);
    expect(sortCards(rows, { key: "serial", ascending: true }).map((row) => row.id)).toEqual([2, 3, 1]);
  });

  it("flips the sort on the same column; cost starts highest first", () => {
    expect(nextSort({ key: "serial", ascending: true }, "serial")).toEqual({ key: "serial", ascending: false });
    expect(nextSort({ key: "serial", ascending: true }, "cost_cents")).toEqual({ key: "cost_cents", ascending: false });
  });

  it("shows a group's card count with its cost", () => {
    expect(costLabel(rows[2], (cents) => `$${cents / 100}`)).toBe("$10 (40 cards)");
    expect(costLabel(rows[0], (cents) => `$${cents / 100}`)).toBe("$5");
  });

  it("counts days in stock for cards on hand only", () => {
    const today = new Date(2026, 11, 21);
    expect(daysInStock(rows[2], today)).toBe(20);
    expect(daysInStock({ ...rows[2], status: "sold" }, today)).toBeNull();
    expect(daysInStock(rows[0], today)).toBeNull();
  });

  it("puts blanks last whichever way a column is sorted", () => {
    const up = sortCards(rows, { key: "listed_price_cents", ascending: true }).map((row) => row.id);
    const down = sortCards(rows, { key: "listed_price_cents", ascending: false }).map((row) => row.id);
    expect(up).toEqual([3, 2, 1]);
    expect(down).toEqual([3, 2, 1]);
  });
});
