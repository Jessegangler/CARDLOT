import { expect, it } from "vitest";
import type { CardRow } from "./cardsApi";
import { cardsCsv } from "./cardsCsv";

it("exports plain dollars, quotes commas, and never lets a title run as a formula", () => {
  const card: CardRow = {
    id: 1,
    serial: "CL-000001",
    description: '=TEST "Rookie"',
    status: "at_grader",
    cost_cents: 1250,
    group_count: 1,
    lot: "TEST show, Dec 14",
    purchase_date: "2026-12-14",
    listed_price_cents: null,
    listed_date: null,
    sport: "",
    assigned_to: "",
    location: "",
    times_shown: 0,
  };
  const [heading, row] = cardsCsv([card]).split("\r\n");
  expect(heading).toContain("Serial #,Status,Card title");
  expect(row).toBe(`CL-000001,At grader,"'=TEST ""Rookie""",1,,"TEST show, Dec 14",,,2026-12-14,12.50,,`);
});
