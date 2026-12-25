import { expect, it } from "vitest";
import { inStock } from "../analytics/analyticsLogic";
import type { CardRow } from "../cards/cardsApi";
import { statusLabel } from "../cards/cardTableLogic";
import type { ConsignmentPage } from "./consignmentApi";
import { balanceLabel, feeCents, peopleOf, readFee, splitNote, statementText, withEbayNote } from "./consignmentLogic";

const percent = (points: number) => ({ fee_basis_points: points, fee_per_card_cents: null });
const flat = (cents: number) => ({ fee_basis_points: null, fee_per_card_cents: cents });
const theirs = { direction: "in" as const, name: "TEST Mike", ...percent(2000) };

it("works out the fee as the server does", () => {
  expect(feeCents(percent(2000), 10_000)).toBe(2000);
  expect(feeCents(percent(1250), 1004)).toBe(126); // 125.5, half up
  expect(feeCents(flat(500), 10_000)).toBe(500);
  expect(feeCents(flat(500), 300)).toBe(300);
});

it("reads a typed fee, and refuses what isn't one", () => {
  expect(readFee("percent", "12.5%")).toEqual(percent(1250));
  expect(readFee("amount", "5")).toEqual(flat(500));
  for (const typed of ["", "101", "-5", "ten"]) expect(readFee("percent", typed)).toBeNull();
  expect(readFee("amount", "")).toBeNull();
});

it("says who gets what before a card is sold", () => {
  const card = { consignment: theirs, lowest_price_cents: 9000 };
  expect(splitNote(card, null)).toBe("Belongs to TEST Mike. Lowest price $90.00.");
  expect(splitNote(card, 10_000)).toBe("Belongs to TEST Mike. They get $80.00, we keep $20.00.");
  expect(splitNote(card, 5000)).toContain("Below their lowest price, $90.00.");
  expect(splitNote({ consignment: null }, 10_000)).toBe("");
  expect(splitNote({ consignment: { ...theirs, direction: "out" } }, 10_000)).toBe("");
});

it("names the other person in the status, and counts only our own cards as stock", () => {
  const out = { ...theirs, direction: "out" as const };
  expect(statusLabel({ status: "with_seller", consignment: out })).toBe("With TEST Mike");
  expect(statusLabel({ status: "listed", consignment: theirs })).toBe("Listed, belongs to TEST Mike");
  expect(statusLabel({ status: "sold", consignment: theirs })).toBe("Sold");
  const cards = [
    { status: "hold", consignment: theirs },
    { status: "with_seller", consignment: out },
  ] as CardRow[];
  expect(inStock(cards)).toEqual([cards[1]]);
});

const card = {
  serial: "CL-000001",
  listed_price_cents: null,
  lowest_price_cents: null,
  ended_date: null,
  lost_owed_cents: 0,
  sold: [],
};
const deal = { contact_id: 7, name: "TEST Mike", reach: "", due_date: null, notes: "", start_date: "2026-12-01" };
const page: ConsignmentPage = {
  consignments: [
    {
      ...deal,
      ...percent(2000),
      id: 1,
      direction: "in",
      cards: [
        {
          ...card,
          card_id: 1,
          description: "TEST card one",
          state: "sold",
          sold: [
            {
              sale_item_id: 1,
              sold_date: "2026-12-05",
              price_cents: 10_000,
              refunded_cents: 0,
              fee_cents: 2000,
              owner_cents: 8000,
            },
          ],
        },
        { ...card, card_id: 2, description: "TEST card two", state: "open" },
      ],
    },
    { ...deal, ...percent(1000), id: 2, contact_id: 8, name: "TEST Ann", direction: "in", cards: [] },
  ],
  balances: [{ contact_id: 7, direction: "in", open_cents: 5000 }],
  payments: [
    { id: 1, contact_id: 7, direction: "in", paid_date: "2026-12-06", amount_cents: 3000, payment_method: "bank" },
    { id: 2, contact_id: 7, direction: "out", paid_date: "2026-12-06", amount_cents: 999, payment_method: "bank" },
  ],
};

it("groups deals by person, whoever still has something open first", () => {
  expect(peopleOf(page, "in").map((person) => person.name)).toEqual(["TEST Mike", "TEST Ann"]);
  expect(peopleOf(page, "out")).toEqual([]);
});

it("writes a statement the owner can check", () => {
  const text = statementText(peopleOf(page, "in")[0], "2026-12-10", "TEST Cards");
  expect(text).toContain("TEST card one, sold for $100.00, our fee $20.00, yours $80.00");
  expect(text).toContain("paid $30.00");
  expect(text).not.toContain("$9.99");
  expect(text).toContain("Still for sale\nTEST card two");
  expect(text).toMatch(/Still to be paid to you: \$50\.00$/);
});

it("counts a fee per card for every card of a pile, and puts piles on the statement", () => {
  const perCard = { fee_basis_points: null, fee_per_card_cents: 25 };
  expect([feeCents(perCard, 400, 10), feeCents(perCard, 200, 10)]).toEqual([250, 200]);
  const pile = {
    id: 5,
    name: "TEST box",
    asking_price_cents: null,
    left: 175,
    sold: 20,
    price_cents: 1001,
    owner_cents: 801,
    given_back: 0,
    lost: 5,
    lost_owed_cents: 300,
  };
  const [person] = peopleOf({ ...page, consignments: [{ ...page.consignments[0], cards: [], piles: [pile] }] }, "in");
  const text = statementText(person, "2026-12-10", "TEST Cards");
  expect(text).toContain("TEST box: 20 cards sold for $10.01, our fee $2.00, yours $8.01");
  expect(text).toContain("TEST box: 5 cards lost with us, yours $3.00");
  expect(text).toContain("Still for sale\nTEST box: 175 cards");
});

it("says which way the money goes, also when too much was paid", () => {
  expect(balanceLabel("in", 5000)).toBe("We owe them $50.00");
  expect(balanceLabel("in", -5000)).toBe("They owe us $50.00");
  expect(balanceLabel("out", 5000)).toBe("They owe us $50.00");
  expect(balanceLabel("out", 0)).toBe("Settled up");
});

it("asks a person to end the eBay listing", () => {
  expect(withEbayNote("Saved.", [])).toBe("Saved.");
  expect(withEbayNote("Saved.", ["CL-000001"])).toBe("Saved. CL-000001 was Listed: end its eBay listing.");
});
