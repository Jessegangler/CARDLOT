import { describe, expect, it } from "vitest";
import {
  UNKNOWN,
  changesFrom,
  conflicts,
  describe as say,
  EMPTY_FORM,
  idsBetween,
  isTyping,
  preview,
  refused,
  toggled,
  writtenOver,
} from "./bulkEditLogic";
import type { CardRow } from "./cardsApi";

function card(id: number, changes: Partial<CardRow> = {}): CardRow {
  return {
    id,
    serial: `CL-00000${id}`,
    description: `TEST card ${id}`,
    status: "hold",
    cost_cents: 1000,
    group_count: 1,
    lot: "",
    purchase_date: "2026-12-01",
    listed_price_cents: 2000,
    listed_date: null,
    sport: "",
    assigned_to: "",
    location: "Box 1",
    times_shown: 0,
    ...changes,
  };
}
const ROWS = [card(1), card(2), card(3), card(4)];

describe("picking cards", () => {
  it("takes the range between two rows, either way round", () => {
    expect(idsBetween(ROWS, 2, 4)).toEqual([2, 3, 4]);
    expect(idsBetween(ROWS, 4, 2)).toEqual([2, 3, 4]);
    expect(idsBetween(ROWS, 9, 2)).toEqual([2]);
  });

  it("ticks and unticks one card", () => {
    expect([...toggled(new Set([1]), 2)]).toEqual([1, 2]);
    expect([...toggled(new Set([1, 2]), 1)]).toEqual([2]);
  });
});

describe("the edit bar", () => {
  it("sends only what was filled in", () => {
    expect(changesFrom({ ...EMPTY_FORM, location: " Box 3 " })).toEqual({ changes: { location: "Box 3" } });
    expect(changesFrom({ ...EMPTY_FORM, price: "$18.50", status: "listed" })).toEqual({
      changes: { listed_price_cents: 1850, status: "listed" },
    });
    expect(changesFrom({ ...EMPTY_FORM, price: "-10", priceMode: "percent" })).toEqual({
      changes: { price_change_percent: -10 },
    });
  });

  it("fills in what is on the card, and says what it would write over", () => {
    const form = {
      ...EMPTY_FORM,
      sport: "Baseball",
      texts: { team: " TEST Owls ", year: "" },
      flags: { is_rookie: "no" },
    };
    const { changes } = changesFrom(form as typeof EMPTY_FORM) as { changes: object };
    expect(changes).toEqual({ sport: "Baseball", team: "TEST Owls", is_rookie: false });
    expect(say(changes)).toBe("sport to Baseball, team to TEST Owls, rookie (RC) to no");
    const cards = [card(1, { team: "TEST Hawks", is_rookie: true }), card(2, { team: "TEST Owls" }), card(3)];
    expect(preview(cards[0], changes)).toEqual([
      "sport (blank) → Baseball",
      "team TEST Hawks → TEST Owls",
      "rookie (RC) yes → no",
    ]);
    expect(writtenOver(cards, changes)).toEqual(["team on 1 card"]);
    expect(changesFrom({ ...EMPTY_FORM, texts: { year: "2025-2026 season" } })).toHaveProperty("problem");
  });

  it("explains what's missing or wrong instead of sending it", () => {
    expect(changesFrom(EMPTY_FORM)).toEqual({ problem: "Fill in at least one thing to change." });
    expect("problem" in changesFrom({ ...EMPTY_FORM, price: "abc" })).toBe(true);
    expect("problem" in changesFrom({ ...EMPTY_FORM, price: "-95", priceMode: "percent" })).toBe(true);
  });

  it("never asks to mark cards sold, lost or at the grader, or to change cost", () => {
    for (const status of ["sold", "lost", "at_grader"]) {
      const made = changesFrom({ ...EMPTY_FORM, location: "Box 3", status } as never);
      expect(made).toEqual({ problem: "Here a card can only go to Hold or Listed." });
    }
    const made = changesFrom({ ...EMPTY_FORM, location: "Box 3", cost: "1" } as never);
    expect(made).toEqual({ changes: { location: "Box 3" } });
  });

  it("names the cards the server would refuse, before sending", () => {
    const rows = [card(1), card(2, { status: "sold" }), card(3, { listed_price_cents: null })];
    expect(refused(rows, { status: "listed" }).map((c) => c.id)).toEqual([2]);
    expect(refused(rows, { price_change_percent: 10 }).map((c) => c.id)).toEqual([3]);
    expect(refused(rows, { location: "Box 3" })).toEqual([]);
  });

  it("sums up the change, with old and new values", () => {
    const changes = { location: "Box 3", price_change_percent: -10 };
    expect(say(changes)).toBe("price down 10%, location to Box 3");
    expect(preview(card(1), changes)).toEqual(["price $20.00 → $18.00", "location Box 1 → Box 3"]);
  });

  it("finds what contradicts the graded and numbered answers in the whole selection (#483)", () => {
    const graded = [1, 2, 3, 4].map((id) => card(id, { graded_answer: "Yes", grader: "PSA", grade: "9" }));
    const cards = [...graded, card(5, { graded_answer: "No", print_run: "12/99" })];
    expect(conflicts(cards, { grade: "10" })).toMatchObject([
      { serial: "CL-000005", details: "Grade 10", canClear: false },
    ]);
    expect(conflicts(cards, { numbered_answer: "No" })).toEqual([
      { id: 5, serial: "CL-000005", held: { print_run: "12/99" }, details: "Numbered 12/99", canClear: true },
    ]);
    expect(conflicts(cards, { condition: "Mint" })).toHaveLength(4);
    expect(conflicts(cards, { location: "Box 3" })).toEqual([]);
  });

  it("keeps an unknown answer apart from one that is left alone", () => {
    const made = changesFrom({ ...EMPTY_FORM, texts: { graded_answer: UNKNOWN, numbered_answer: "" } });
    expect(made).toEqual({ changes: { graded_answer: "" } });
    expect(say({ graded_answer: "" })).toBe("graded? to Unknown");
    expect(writtenOver([card(1, { graded_answer: "Yes" })], { graded_answer: "" })).toEqual(["graded? on 1 card"]);
  });

  it("leaves the keys alone while typing", () => {
    expect(isTyping({ tagName: "INPUT" } as never)).toBe(true);
    expect(isTyping({ tagName: "TR", isContentEditable: false } as never)).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});
