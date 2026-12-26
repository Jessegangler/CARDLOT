import { afterEach, describe, expect, it } from "vitest";
import {
  applyReading,
  changeFact,
  changeKind,
  changeSport,
  entryProblems,
  newEntry,
  purchaseCard,
  type CardReading,
} from "../addCards/cardEntryLogic";
import { emptyBatch, shareWithRows } from "../bulkAddLogic";
import { draftOf, fieldLabel, offeredSports, sportIcon, withKind, type CardRecord } from "./cardEditLogic";
import { BLANK_FACTS } from "./cardFacts";
import { isWorthShowing } from "./cardTableLogic";
import { asksKind, hasFact, offeredKinds, setKindsSold } from "./kinds";

afterEach(() => setKindsSold(undefined));

describe("kinds of card (#436)", () => {
  it("never asks a business that sells only sports cards", () => {
    expect([asksKind(), newEntry().kind, hasFact("sports", "language")]).toEqual([false, "sports", false]);
    expect(isWorthShowing("kind", ["sports"], []) || isWorthShowing("language", [""], [])).toBe(false);
    expect(offeredSports().some(({ name }) => name === "Pokémon")).toBe(false);
    // A card from before that is something else can still be changed.
    expect(offeredKinds("game")).toEqual(["sports", "game"]);
  });

  it("asks a game card for its character and game, and a sealed box for neither", () => {
    setKindsSold(["game", "sealed_box"]);
    const card = newEntry();
    expect(card.kind).toBe("game");
    expect(entryProblems(card)).toEqual(["title", "character", "game", "price"]);
    expect(entryProblems(changeKind(card, "sealed_box"))).toEqual(["title", "sport or game", "price"]);
    expect(entryProblems(changeKind(card, "other"))).toEqual(["title", "price"]);
    expect([sportIcon("Pokémon"), fieldLabel("player", "game")]).toEqual(["🎴", "Character"]);
  });

  it("empties what the new kind has no box for, and keeps the rest", () => {
    const typed = changeSport(changeFact(changeFact(newEntry(), "team", "TEST Owls"), "year", "2025"), "Hockey");
    const box = changeKind(changeFact(typed, "is_rookie", true), "sealed_box");
    expect([box.facts.team, box.facts.is_rookie, box.facts.year, box.sport]).toEqual(["", false, "2025", "Hockey"]);
    expect(changeKind(box, "game").sport).toBe(""); // hockey is no game
    expect(purchaseCard(box).details?.kind).toBe("sealed_box");

    const saved = { ...BLANK_FACTS, sport: "Hockey", team: "TEST Owls", year: "2025", lot: "" } as CardRecord;
    const draft = withKind(draftOf(saved), "game");
    expect([draft.kind, draft.sport, draft.team, draft.year]).toEqual(["game", "", "", "2025"]);
  });

  it("gives a batch its kind, but not a card someone made something else", () => {
    setKindsSold(["sports", "game", "other"]);
    const rows = [newEntry(), changeKind(newEntry(), "other")];
    const batch = shareWithRows({ ...emptyBatch(), rows }, "kind", "game");
    expect([batch.shared.kind, ...batch.rows.map((row) => row.kind)]).toEqual(["game", "game", "other"]);
  });

  it("takes nothing from a picture that the card has no box for", () => {
    const { condition: _condition, notes: _notes, language: _language, ...blank } = BLANK_FACTS;
    const reading: CardReading = { ...blank, player: "TEST", team: "TEST Owls", sport: "Hockey", unsure: ["team"] };
    const front = new File(["TEST"], "front.jpg");
    const read = applyReading({ ...changeKind(newEntry(), "game"), front }, { front, back: null }, reading);
    expect([read.facts.player, read.facts.team, read.sport, read.unsure]).toEqual(["TEST", "", "", []]);
  });
});
