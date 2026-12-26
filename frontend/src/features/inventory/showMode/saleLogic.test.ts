import { afterEach, describe, expect, it } from "vitest";
import { MICHIGAN } from "../../../test/michiganTax";
import type { CardRow } from "../cards/cardsApi";
import {
  checkSale,
  draftOf,
  emptyDraft,
  isBelowCost,
  lineName,
  pileCard,
  saleCard,
  splitByWeight,
  toSend,
  usedUp,
} from "./saleLogic";
import type { ShowSale } from "./showModeLogic";

const card = (more: Partial<CardRow>) =>
  saleCard({
    id: 1,
    serial: "TEST",
    description: "TEST",
    status: "hold",
    group_count: 1,
    cost_cents: 0,
    ...more,
  } as CardRow);
const draft = (total: string, ...paid: string[]) => ({
  ...emptyDraft(),
  total,
  cards: paid.map((one, index) => ({ ...card({ id: index + 1, listed_price_cents: 300 }), paid: one })),
});

afterEach(() => localStorage.clear());

it("weighs cards and splits a price like the server (tests/test_show_prices.py)", () => {
  const weights = [6000, 1200, 800].map((listed_price_cents) => card({ listed_price_cents }).weight);
  expect(splitByWeight(5660, [...weights, pileCard({ cards: 1000, cost_cents: 10000 }, 20, "").weight])).toEqual([
    4142, 690, 690, 138,
  ]);
  expect(card({ seen_sold_price_cents: 5000, cost_cents: 9000 }).weight).toBe(3000);
  expect(card({ cost_cents: 2000, group_count: 10 })).toMatchObject({ weight: 300, cost_cents: 200 });
  expect(splitByWeight(3, [0, 0])).toEqual([2, 1]);
});

describe("the price of a sale", () => {
  it("is shared by the cards without their own price", () => {
    expect(checkSale(draft("30", "10", "", ""), MICHIGAN)).toEqual({
      totalCents: 3000,
      buyerPaysCents: 3000,
      shares: [1000, 1000, 1000],
      problem: "",
    });
  });

  it("adds up by itself when every card has one", () => {
    expect(checkSale(draft("", "10", "5"), MICHIGAN)).toEqual({
      totalCents: 1500,
      buyerPaysCents: 1500,
      shares: [1000, 500],
      problem: "",
    });
  });

  it("says what is in the way", () => {
    const problem = (total: string, ...paid: string[]) => checkSale(draft(total, ...paid), MICHIGAN).problem;
    expect(problem("15")).toMatch(/Add a card/);
    expect(problem("", "", "")).toMatch(/what the buyer pays/);
    expect(problem("abc", "")).toMatch(/like 15/);
    expect(problem("20", "10", "5")).toBe("The cards add up to $15.00, not $20.00.");
    expect(problem("5", "10", "")).toMatch(/add up to \$10.00/);
    expect(problem("10", "10", "")).toMatch(/Nothing is left for the other cards/);
  });

  it("is opened again without the tax that came on top", () => {
    const onTop = { ...MICHIGAN, percent: 7.25, shows_include_tax: false };
    const sold = { total_cents: 2145, tax_cents: 145, payment_method: "show_cash", buyer: "" } as ShowSale;
    const again = draftOf(sold, draft("", "").cards, onTop);
    expect(again.total).toBe("20.00");
    expect(checkSale(again, onTop)).toMatchObject({ totalCents: 2000, buyerPaysCents: 2145, problem: "" });
    expect(toSend(again, onTop).total_cents).toBe(2000);
    expect(draftOf(sold, [], MICHIGAN).total).toBe("21.45");
  });

  it("counts the tax before calling it a loss", () => {
    expect(isBelowCost(card({ cost_cents: 950 }), 1000, MICHIGAN)).toBe(true);
    expect(isBelowCost(card({ cost_cents: 943 }), 1000, MICHIGAN)).toBe(false);
  });
});

it("offers a group until all its cards are in a sale", () => {
  const pair = card({ id: 5, group_count: 2 });
  expect(usedUp([{ ...emptyDraft(), cards: [pair] }])).toEqual([]);
  expect(
    usedUp([
      { ...emptyDraft(), cards: [pair] },
      { ...emptyDraft(), cards: [pair] },
    ]),
  ).toEqual([5]);
});

it("sells by count from the low-value pile, also more than it holds", () => {
  const pile = { cards: 100, cost_cents: 1000 };
  const some = pileCard(pile, 500, "");
  expect(some).toMatchObject({ id: null, count: 500, cost_cents: 1000 });
  expect(lineName(some)).toBe("500 low-value cards");
  const named = pileCard({ cards: 0, cost_cents: 0 }, 1, " TEST card ");
  expect(lineName(named)).toBe("TEST card");
  expect(toSend({ ...emptyDraft(), total: "10", cards: [some, named] }, MICHIGAN).cards).toEqual([
    { card_id: null, pile_id: null, count: 500, description: "", paid_cents: null },
    { card_id: null, pile_id: null, count: 1, description: "TEST card", paid_cents: null },
  ]);
  expect(usedUp([{ ...emptyDraft(), cards: [some, named] }])).toEqual([]);
});

it("sells from a pile with a name, and asks for a price when its cards are someone else's", () => {
  const box = { id: 3, name: "TEST dollar box", cards: 100, cost_cents: 2000 };
  const some = pileCard(box, 5, "", null, box);
  expect(lineName(some)).toBe("5 x TEST dollar box");
  expect(some.cost_cents).toBe(100);
  const theirs = pileCard({ cards: 9, cost_cents: 0 }, 2, "", null, {
    ...box,
    id: 4,
    name: "TEST their box",
    consignment: { id: 1 } as never,
  });
  const draft = { ...emptyDraft(), total: "10", cards: [some, theirs] };
  expect(checkSale(draft, MICHIGAN).problem).toMatch(/^Type what the buyer pays for the cards from TEST their box/);
  const priced = { ...draft, cards: [some, { ...theirs, paid: "4" }] };
  expect(checkSale(priced, MICHIGAN).problem).toBe("");
  expect(toSend(priced, MICHIGAN).cards.map((card) => card.pile_id)).toEqual([3, 4]);
  expect(checkSale({ ...draft, cards: [theirs] }, MICHIGAN).problem).toBe("");
});
