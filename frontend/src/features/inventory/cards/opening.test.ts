import { describe, expect, it } from "vitest";
import { newEntry, type CardEntry } from "../addCards/cardEntryLogic";
import { costOfOne, kindInside, openingEntryProblems, openingProblem, shareEvenly } from "./openingLogic";

const card = (more: Partial<CardEntry>): CardEntry => ({ ...newEntry(), title: "TEST pull", sport: "Hockey", ...more });
const single = (price: string) => {
  const entry = card({ price });
  return { ...entry, facts: { ...entry.facts, player: "Sam Testman" } };
};
const commons = (price: string, count = "90") => card({ price, count });

describe("opening a sealed box", () => {
  it("shares its cost to the cent, a group counting as all its cards", () => {
    const shared = shareEvenly(10000, [single(""), single(""), commons("", "5")]).map((entry) => entry.price);
    expect(shared).toEqual(["14.29", "14.29", "71.42"]);
    expect(openingProblem(10000, shareEvenly(10000, [single(""), single(""), commons("", "5")]))).toBe("");
  });

  it("says what is left to share out, and lets commons cost nothing", () => {
    expect(openingEntryProblems(commons("0"))).toEqual([]);
    expect(openingEntryProblems(commons(""))).toEqual(["price"]);
    expect(openingProblem(5000, [single("40"), commons("0")])).toBe("$10.00 of the cost still has to go to a card.");
    expect(openingProblem(5000, [single("60")])).toBe("The cards cost $10.00 more than the box did.");
    expect(openingProblem(5000, [])).toBe("Add the cards that came out.");
  });

  it("knows what one of several cost, and what is inside", () => {
    expect(costOfOne({ cost_cents: 10001, group_count: 2 })).toBe(5000);
    expect([kindInside("Pokémon"), kindInside("Hockey")]).toEqual(["game", "sports"]);
  });
});
