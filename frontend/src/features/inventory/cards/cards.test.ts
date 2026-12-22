import { afterEach, describe, expect, it, vi } from "vitest";
import { cardsPath, loadCards, type CardQuery, type CardRow } from "./cardsApi";
import { NO_FILTERS, centsLimit, costLabel, countFilters, daysInStock, filterChips, nextSort } from "./cardTableLogic";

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

const everything: CardQuery = {
  statuses: [],
  search: "",
  filters: NO_FILTERS,
  sort: { key: "serial", ascending: true },
  limit: 200,
};

afterEach(() => vi.unstubAllGlobals());

describe("card database", () => {
  it("builds the query with a repeated status, the search, the filters and the sort", () => {
    const query = { ...everything, statuses: ["hold", "listed"], search: " judge ", limit: 100 } as CardQuery;
    expect(cardsPath(query)).toBe("/api/inventory/cards?status=hold&status=listed&search=judge&sort=serial&limit=100");
    const filters = {
      ...NO_FILTERS,
      sport: ["", "Hockey"],
      player: ["Test Alpha"],
      is_rookie: false,
      cost_max_cents: 500,
    };
    expect(cardsPath({ ...everything, filters, sort: { key: "cost_cents", ascending: false }, limit: 200 })).toBe(
      "/api/inventory/cards?sport=&sport=Hockey&player=Test+Alpha&is_rookie=false&cost_max_cents=500&sort=cost_cents&descending=true&limit=200",
    );
  });

  it("asks for more than the server's page size in steps", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (path: string) => {
      fetched.push(path);
      const count = path.includes("offset=500") ? 62 : 500;
      return new Response(JSON.stringify(Array(count).fill(rows[0])), { headers: { "X-Total-Count": "562" } });
    });
    const page = await loadCards({ ...everything, limit: 600 });
    expect([page.items.length, page.total]).toEqual([562, 562]);
    expect(fetched).toEqual([
      "/api/inventory/cards?sort=serial&limit=500",
      "/api/inventory/cards?sort=serial&limit=100&offset=500",
    ]);
  });

  it("counts the filters in use and reads the amounts typed", () => {
    expect(countFilters(NO_FILTERS)).toBe(0);
    expect(countFilters({ ...NO_FILTERS, sport: [""], cost_min_cents: 0 })).toBe(2);
    expect(["$1,250.5", "5", ".99", "5.", "", ".", "abc"].map(centsLimit)).toEqual([
      125050,
      500,
      99,
      500,
      null,
      null,
      null,
    ]);
  });

  it("says each filter in words, and takes only that one off", () => {
    const filters = { ...NO_FILTERS, sport: ["Hockey", ""], is_rookie: false, cost_min_cents: 250 };
    const chips = filterChips(filters);
    expect(chips.map((chip) => chip.label)).toEqual([
      "Hockey",
      "Sport: not filled in",
      "Not rookie",
      "Cost from $2.50",
    ]);
    expect(chips[0].without).toEqual({ ...filters, sport: [""] });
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
});
