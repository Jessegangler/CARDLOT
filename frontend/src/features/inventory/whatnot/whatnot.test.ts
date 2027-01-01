import { afterEach, describe, expect, it } from "vitest";
import type { ShowCard, StreamShow } from "./whatnotApi";
import { loadDraft, movedOrder, nextStep, oldMarks, resultsOf, storeDraft, streamOf, type Mark } from "./whatnotLogic";

function row(id: number, mark: Mark | null = null, more: Partial<ShowCard> = {}): ShowCard {
  const card = { id, serial: `CL-00000${id}`, description: `TEST card ${id}`, cost_cents: 500, times_shown: 0 };
  return {
    card: card as ShowCard["card"],
    listed_cents: 1000,
    mark,
    mark_cents: mark === "sold" ? 1500 : null,
    mark_bundle: null,
    marked_at: mark ? `2026-12-22T20:0${id}:00Z` : null,
    pile_cards: null,
    ...more,
  };
}
const show = (...cards: ShowCard[]) => ({ id: 7, cards }) as StreamShow;
const ids = (rows: ShowCard[]) => rows.map(({ card }) => card.id);

describe("where the stream is", () => {
  it("puts the first card without a mark up now, and adds up the sold ones", () => {
    const stream = streamOf(show(row(3, "sold"), row(1, "no_bids"), row(2), row(4), row(5, "sold")));
    expect(stream.current?.card.id).toBe(2);
    expect(ids(stream.next)).toEqual([4]);
    expect(stream.last?.card.id).toBe(5);
    expect([stream.soldCount, stream.soldCents, stream.costCents]).toEqual([2, 3000, 1000]);
    expect(streamOf(show(row(1, "sold"))).current).toBeNull();
  });

  it("moves waiting cards, and keeps the shown ones first", () => {
    const now = show(row(1, "sold"), row(2), row(3), row(4));
    expect(movedOrder(now, 4, 2)).toEqual([1, 4, 2, 3]);
    expect(movedOrder(now, 2, 3)).toEqual([1, 3, 2, 4]);
    expect(movedOrder(now, 1, 3)).toEqual([1, 2, 3, 4]);
  });
});

describe("the results", () => {
  it("gives every card one, and leaves the cards that never came up as they are", () => {
    const pair = { mark_bundle: 1 };
    expect(resultsOf(show(row(1, "sold", pair), row(2, "sold", pair), row(3, "no_bids"), row(4)))).toEqual([
      { card_id: 1, result: "sold", sold_cents: 1500, bundle: 1 },
      { card_id: 2, result: "sold", sold_cents: 1500, bundle: 1 },
      { card_id: 3, result: "no_bids", sold_cents: null, bundle: null },
      { card_id: 4, result: "cancelled", sold_cents: null, bundle: null },
    ]);
  });

  it("follows the no-bid path: back of the pile, then 2-for-1, then the Bundle box", () => {
    expect([0, 1, 2].map((shown) => nextStep("no_bids", shown))).toEqual([
      "Back of the pile",
      "Try it in a 2-for-1",
      "Goes to the Bundle box",
    ]);
  });
});

describe("what an older CARDLOT left in the browser", () => {
  afterEach(() => localStorage.clear());
  const keep = (id: number | null) => {
    const card = (cardId: number, result: string, soldCents = 0, bundle: number | null = null) => ({
      ...{ cardId, serial: `CL-00000${cardId}`, description: "TEST", listedCents: 1250, result, soldCents, bundle },
    });
    const cards = [
      card(1, "sold", 2000, 1),
      card(2, "sold", 0, 1),
      card(3, "no_bids"),
      card(4, "pending"),
      card(5, "sold"),
    ];
    const old = { id, name: "TEST show", date: "2026-12-22", giveawayCards: 5, cards };
    localStorage.setItem("cardlot_whatnot_show", JSON.stringify(old));
  };

  it("brings the marks of a saved show along, a 2-for-1 once", () => {
    keep(7);
    expect(oldMarks(7)).toEqual([
      { cardId: 1, mark: "sold", soldCents: 2000, withCardId: 2 },
      { cardId: 3, mark: "no_bids", soldCents: null, withCardId: null },
    ]);
    expect(oldMarks(8)).toEqual([]);
    expect(loadDraft()).toBeNull();
  });

  it("keeps a show that was still being planned", () => {
    keep(null);
    expect(loadDraft()?.cards[0]).toMatchObject({ cardId: 1, listed: "12.50" });
    expect(loadDraft()?.giveawayCards).toBe(5);
  });
});

it("keeps the show they are planning apart from one in the made-up business (#441)", () => {
  const plan = (name: string) => ({ name, date: "2026-10-01", giveawayCards: 0, cards: [] });
  storeDraft(plan("TEST ours"));
  sessionStorage.setItem("cardlot.looking-around", "yes");
  expect(loadDraft()).toBeNull();
  storeDraft(plan("TEST made up"));
  storeDraft(null);
  sessionStorage.clear();
  expect(loadDraft()?.name).toBe("TEST ours");
  storeDraft(null);
});
