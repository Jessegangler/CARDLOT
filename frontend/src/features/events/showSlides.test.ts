import { expect, it } from "vitest";
import type { ShowResults } from "./eventsApi";
import { quietShow as nothing } from "./quietShow.testData";
import { buildShowRecap } from "./showSlides";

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
  const table_fee = { entry_id: 9, entry_date: "2026-12-18", reference: "TEST table", cents: 7500 };
  const withFee = buildShowRecap({ ...made, table_fee, profit_cents: 10000 }, null);
  expect(withFee.find((slide) => slide.key === "cost")?.headline).toBe("$75.00");
  expect(withFee.find((slide) => slide.key === "profit")?.headline).toBe("$25.00");
  expect(withFee.find((slide) => slide.key === "profit")?.text).toMatch(/less what the cards cost and the table fee/);
  expect(text("compared")?.headline).toBe("$20.00 more in sales!");
});
