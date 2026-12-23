import { expect, it } from "vitest";
import type { Sale } from "../performance/performanceApi";
import { salesCsv } from "./salesTableLogic";

it("keeps a loss as a number in the CSV, so a sum counts it, and says when fees are not known", () => {
  const sale: Sale = {
    card_id: 1,
    serial: "CL-900001",
    description: "=Made-up card",
    sport: "Hockey",
    lot: "",
    channel: "ebay",
    sold_date: "2026-12-01",
    price_cents: 1000,
    net_cents: 1000,
    fees_known: false,
    cost_cents: 1550,
    profit_cents: -550,
    days_to_sell: null,
    location: "TEST box",
  };
  expect(salesCsv([sale]).split("\r\n")[1]).toBe(
    "2026-12-01,CL-900001,'=Made-up card,Hockey,,eBay,10.00,,15.50,-5.50,No,,TEST box",
  );
});
