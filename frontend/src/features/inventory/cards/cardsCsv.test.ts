import { expect, it } from "vitest";
import type { CardRow } from "./cardsApi";
import { cardsCsv } from "./cardsCsv";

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

it("exports plain dollars, quotes commas, and never lets a title run as a formula", () => {
  const [heading, row] = cardsCsv([card]).split("\r\n");
  expect(heading).toContain("Serial #,Status,Card title");
  expect(row).toBe(`CL-000001,At grader,"'=TEST ""Rookie""",1,,"TEST show, Dec 14",,,2026-12-14,12.50,,`);
});

it("has a column for each extra field, safe against formulas, only when a card has one", () => {
  const usual = cardsCsv([card]).split("\r\n");
  expect(cardsCsv([{ ...card, extra_fields: {} }]).split("\r\n")).toEqual(usual);
  const extras = { Mood: "=1+1", "@Shelf": "-5", Status: "TEST away" };
  const [heading, first, second] = cardsCsv([card, { ...card, extra_fields: extras }]).split("\r\n");
  expect(heading).toBe(`${usual[0]},Mood,'@Shelf,Status (extra field)`);
  expect(first).toBe(`${usual[1]},,,`);
  expect(second).toBe(`${usual[1]},'=1+1,-5,TEST away`);
});
