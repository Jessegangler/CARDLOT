import { describe, expect, it } from "vitest";
import { BLANK_FACTS } from "./cardFacts";
import { changedFields, draftOf, draftProblems, updateBody, type CardRecord } from "./cardEditLogic";

const card: CardRecord = {
  ...BLANK_FACTS,
  id: 5,
  serial: "CL-000139",
  description: "2025 Topps Chrome Ben Rice #139 RC",
  status: "listed",
  cost_cents: 400,
  purchase_fees_cents: null,
  group_count: 1,
  lot: "JLJ Sag Card Show 2",
  purchase_date: "2026-05-02",
  listed_price_cents: 1299,
  listed_date: "2026-05-26",
  sport: "",
  assigned_to: "eBay",
  location: "",
  times_shown: 0,
  sale: null,
  photos: [],
};

describe("card details editing", () => {
  it("finds no change when nothing was touched, even with a $ or spaces", () => {
    expect(changedFields(card, { ...draftOf(card), listed_price: "$12.99", lot: "JLJ Sag Card Show 2 " })).toEqual([]);
  });

  it("lists exactly the fields that changed and sends only those", () => {
    const draft = { ...draftOf(card), sport: "Baseball", listed_price: "14", location: "Binder 1" };
    expect(changedFields(card, draft)).toEqual(["sport", "listed_price", "location"]);
    expect(updateBody(card, draft)).toEqual({ sport: "Baseball", listed_price_cents: 1400, location: "Binder 1" });
  });

  it("clears a date with null", () => {
    expect(updateBody(card, { ...draftOf(card), listed_date: "" })).toEqual({ listed_date: null });
  });

  it("blocks an empty title, a bad price or a bad date", () => {
    expect(draftProblems({ ...draftOf(card), description: " " })).toHaveLength(1);
    expect(draftProblems({ ...draftOf(card), listed_price: "abc" })).toHaveLength(1);
    expect(draftProblems({ ...draftOf(card), purchase_date: "5/2/26" })).toHaveLength(1);
    expect(draftProblems(draftOf(card))).toEqual([]);
  });

  it("treats a blank listed price as no price, not $0.00", () => {
    const unpriced = { ...card, listed_price_cents: null };
    expect(changedFields(unpriced, draftOf(unpriced))).toEqual([]);
    expect(updateBody(card, { ...draftOf(card), listed_price: "" })).toEqual({ listed_price_cents: null });
  });
});
