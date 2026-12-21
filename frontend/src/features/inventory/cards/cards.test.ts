import { describe, expect, it } from "vitest";
import { cardsPath, type CardRow } from "./cardsApi";
import { costLabel, nextSort, sortCards } from "./cardTableLogic";

const rows: CardRow[] = [
  { id: 1, serial: "CL-000003", description: "Wemby", status: "listed", cost_cents: 500, group_count: 1 },
  { id: 2, serial: "CL-000001", description: "Skenes", status: "hold", cost_cents: 2500, group_count: 1 },
  { id: 3, serial: "CL-000002", description: "Base commons", status: "hold", cost_cents: 1000, group_count: 40 },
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
});
