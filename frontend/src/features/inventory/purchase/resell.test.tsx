import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newEntry, type CardEntry } from "../addCards/cardEntryLogic";
import { NewPurchaseModal } from "./NewPurchaseModal";
import { resellProblems } from "./resellLogic";

const PICTURE = new File(["TEST"], "front.jpg", { type: "image/jpeg" });

function readyCard(changes: Partial<CardEntry> = {}, facts: Partial<CardEntry["facts"]> = {}): CardEntry {
  const blank = newEntry();
  return {
    ...blank,
    title: "2025 TEST Chrome - Sam Testman #1",
    price: "5",
    sport: "Hockey",
    front: PICTURE,
    listedPrice: "20",
    ...changes,
    facts: { ...blank.facts, player: "Sam Testman", condition: "Near Mint", ...facts },
  };
}

describe("what a card needs before it can be resold", () => {
  it.each([
    ["nothing when all is filled in", readyCard(), []],
    ["a front picture", readyCard({ front: null }), ["Card 1: front picture"]],
    ["eBay's lowest price", readyCard({ listedPrice: "0.98" }), ["Card 1: listed price of $0.99 or more"]],
    ["a condition", readyCard({}, { condition: "" }), ["Card 1: condition or grade"]],
    [
      "a condition eBay knows",
      readyCard({}, { condition: "Good" }),
      ['Card 1: another condition (eBay has no "Good")'],
    ],
    ["no condition when graded", readyCard({}, { condition: "", grader: "PSA", grade: "9.5" }), []],
    ["both halves of a grade", readyCard({}, { grader: "PSA" }), ["Card 1: grade from 1 to 10"]],
    ["one card per row", readyCard({ count: "3" }), ["Card 1: one card per row, not a group"]],
    ["no listed date yet", readyCard({ listedDate: "2026-12-01" }), ["Card 1: no listed date (it isn't listed yet)"]],
  ])("%s", (_name, card, problems) => {
    expect(resellProblems([card], [])).toEqual(problems);
  });

  it("follows eBay's own list of required details", () => {
    const required = ["Sport", "Player/Athlete", "Graded", "Year Manufactured", "TEST Type"];
    expect(resellProblems([readyCard()], required)).toEqual([
      'Card 1: year, "TEST Type", which CARDLOT has no box for yet',
    ]);
    expect(resellProblems([readyCard({}, { year: "2025" })], required.slice(0, 4))).toEqual([]);
  });

  it("names every card that isn't ready", () => {
    expect(resellProblems([readyCard(), readyCard({ front: null })], [])).toEqual(["Card 2: front picture"]);
  });
});

describe("the Save and resell button", () => {
  const savePurchase = vi.fn();
  let cardAnswer: () => Response;
  let calls: string[];
  const button = () => screen.getByRole("button", { name: "Save and resell" });
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  beforeEach(() => {
    calls = [];
    cardAnswer = () => new Response(JSON.stringify({ id: 9, serial: "CL-000009" }));
    vi.stubGlobal("fetch", async (path: string) => {
      calls.push(path);
      if (path === "/api/inventory/card-scans") return new Response("null");
      if (path === "/api/inventory/cards/9") return cardAnswer();
      if (path === "/api/bookkeeping/events/purchase") {
        return new Response(
          JSON.stringify({ entry: { id: 1 }, cards: [{ id: 9, serial: "CL-000009" }], warnings: [] }),
        );
      }
      return new Response("{}");
    });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:TEST", revokeObjectURL: () => {} }));
    render(<NewPurchaseModal v={{ role: "approver", canPost: true, closePurchase: vi.fn(), savePurchase }} />);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    savePurchase.mockClear();
  });

  async function fillIn() {
    type("Vendor *", "TEST show");
    type("Card 1 title", "2025 TEST Chrome - Sam Testman #1");
    type("Card 1 player", "Sam Testman");
    type("Card 1 sport", "Hockey");
    type("Card 1 price", "5");
    type("Card total on the receipt *", "5");
    expect(screen.getByRole("button", { name: "Save purchase" })).toBeEnabled();
    expect(button()).toBeDisabled();
    type("Card 1 condition (not graded)", "Near Mint");
    type("Card 1 listed price", "20");
    expect(button()).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Card 1 front picture"), { target: { files: [PICTURE] } });
    await waitFor(() => expect(button()).toBeEnabled());
  }

  it("shows dim until the card is ready, then saves and hands the new card on, without listing it", async () => {
    expect(button()).toBeDisabled();
    await fillIn();
    fireEvent.click(button());
    await waitFor(() =>
      expect(savePurchase).toHaveBeenCalledWith(1, "$5.00", [], "", [{ id: 9, serial: "CL-000009" }]),
    );
    expect(calls).not.toContain("/api/sabo/listings");
  });

  it("keeps the purchase, saved once, when the new card can't be opened", async () => {
    cardAnswer = () => new Response("{}", { status: 500 });
    await fillIn();
    fireEvent.click(button());
    await waitFor(() => expect(savePurchase).toHaveBeenCalledTimes(1));
    expect(savePurchase.mock.calls[0][2]).toEqual([expect.stringContaining("did not open for eBay")]);
    expect(calls.filter((path) => path.endsWith("/events/purchase"))).toHaveLength(1);
  });
});
