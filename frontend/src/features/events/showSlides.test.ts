import { expect, it } from "vitest";
import type { ShowResults } from "./eventsApi";
import { buildShowRecap } from "./showSlides";

const nothing: ShowResults = {
  show_id: 2,
  name: "TEST show",
  show_date: "2026-12-20",
  place: "",
  people: 0,
  sales: {
    count: 0,
    cards: 0,
    from_inventory: 0,
    from_pile: 0,
    total_cents: 0,
    tax_cents: 0,
    net_cents: 0,
    paid: [],
  },
  buys: { count: 0, cards: 0, total_cents: 0, paid: [] },
  trades: {
    count: 0,
    cards_out: 0,
    cards_in: 0,
    even: 0,
    they_paid: 0,
    we_paid: 0,
    cash_in_cents: 0,
    cash_out_cents: 0,
    value_out_cents: 0,
    tax_cents: 0,
  },
  profit_cents: 0,
  cards_without_cost: 0,
  best_sale: null,
  best_pickup: null,
  best_hour: null,
  cash: { start_cents: 0, expected_cents: 0, counted_cents: 0, difference_cents: 0 },
  waiting_entries: 0,
  money_to_arrive: [],
  can_open_again: false,
  previous_show_id: null,
};
const keys = (made: ShowResults, before: ShowResults | null = null) =>
  buildShowRecap(made, before).map((slide) => slide.key);

it("leaves out every slide with nothing to say", () => {
  expect(keys(nothing)).toEqual(["opening", "quiet", "finale"]);
  const pileOnly = { ...nothing.sales, count: 1, cards: 500, from_pile: 500, net_cents: 943 };
  expect(keys({ ...nothing, sales: pileOnly })).toEqual(["opening", "cards", "money", "profit", "finale"]);
});

it("tells the profit as it is, and what isn't in it", () => {
  const made = {
    ...nothing,
    sales: { ...nothing.sales, count: 2, net_cents: 7000 },
    buys: { ...nothing.buys, count: 1, cards: 2, total_cents: 3000 },
    profit_cents: -250,
    cards_without_cost: 40,
  };
  const slides = buildShowRecap(made, { ...nothing, sales: { ...nothing.sales, net_cents: 5000 } });
  const text = (key: string) => slides.find((slide) => slide.key === key);
  expect(text("profit")?.headline).toBe("−$2.50");
  expect(text("profit")?.text).toMatch(/before the table fee.*is stock now.*40 cards without a known cost/);
  expect(text("compared")?.headline).toBe("$20.00 more in sales!");
});
