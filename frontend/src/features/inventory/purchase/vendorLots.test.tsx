// Several cards bought from one vendor become a new numbered lot, in New purchase. Bulk add is in ../bulkAddPublish.test.tsx.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewPurchaseModal } from "./NewPurchaseModal";
import { countCards, isLot, nextLotName } from "./purchaseLogic";

let calls: { path: string; body: Record<string, unknown> }[] = [];
let lots: string[] = [];
let nextCardId = 1;

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path.endsWith("/filter-choices")) return new Response(JSON.stringify({ lots }));
  const body = JSON.parse(String(init?.body));
  calls.push({ path, body });
  const cards = body.cards.map(() => ({ id: nextCardId++ }));
  return new Response(JSON.stringify({ entry: { id: 90 + nextCardId }, cards, warnings: [] }));
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  calls = [];
  lots = [""];
  nextCardId = 1;
  vi.stubGlobal("fetch", vi.fn(fakeServer));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("which purchases are a lot", () => {
  it("is several cards, counting the cards in a group", () => {
    expect([isLot(1), isLot(2)]).toEqual([false, true]);
    expect(countCards([{ description: "TEST base", price: "10", count: "40" }])).toBe(40);
  });
});

describe("the name of a new lot", () => {
  it("numbers a vendor's purchases in order", () => {
    expect(nextLotName(" Schultz ", ["", "Curveball Purchase 4"])).toBe("Schultz Purchase 1");
    expect(nextLotName("Schultz", ["Schultz Purchase 1"])).toBe("Schultz Purchase 2");
    expect(nextLotName("Schultz", ["Schultz Purchase 10", "Schultz Purchase 9"])).toBe("Schultz Purchase 11");
  });

  it("counts lots from the inventory sheet as earlier purchases", () => {
    expect(nextLotName("Schultz", ["Schultz, Apr 30"])).toBe("Schultz Purchase 2");
    expect(nextLotName("Schultz", ["Schultz", "Schultz, Apr 30", "Schultz Purchase 2"])).toBe("Schultz Purchase 4");
  });

  it("keeps the first spelling, and leaves out vendors that only start the same", () => {
    expect(nextLotName("SCHULTZ", ["Schultz Purchase 1"])).toBe("Schultz Purchase 2");
    expect(nextLotName("Sag Card Show", ["Sag Card Show 2, Aug 8", "Sag Card Show 3"])).toBe(
      "Sag Card Show Purchase 1",
    );
  });
});

describe("New purchase", () => {
  const savePurchase = vi.fn();
  const buy = async (cards: number) => {
    render(<NewPurchaseModal v={{ role: "partner", savePurchase }} />);
    type("Vendor *", "TEST Vendor");
    for (let card = 1; card <= cards; card += 1) {
      if (card > 1) press("+ Add a card");
      type(`Card ${card} title`, `TEST card ${card}`);
      type(`Card ${card} player`, "Sam Testman");
      type(`Card ${card} sport`, "Hockey");
      type(`Card ${card} price`, "5");
    }
    type("Card total on the receipt *", String(cards * 5));
    press("Save purchase");
    await waitFor(() => expect(calls).toHaveLength(1));
    return calls[0].body;
  };

  it("starts the vendor's next lot", async () => {
    lots = ["TEST Vendor Purchase 1"];
    expect(await buy(2)).toMatchObject({ lot: "TEST Vendor Purchase 2", reference: "Purchase from TEST Vendor" });
  });

  it("keeps the vendor of a single card, without a lot", async () => {
    expect(await buy(1)).toMatchObject({ lot: "", reference: "Purchase from TEST Vendor" });
  });
});
