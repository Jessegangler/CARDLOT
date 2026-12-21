// Several cards from one vendor become a lot with the vendor's name, on every screen that adds bought cards.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShowModeView } from "../showMode/ShowModeView";
import { TradeModal } from "../trade/TradeModal";
import { NewPurchaseModal } from "./NewPurchaseModal";
import { countCards, lotName } from "./purchaseLogic";

let calls: { path: string; body: Record<string, unknown> }[] = [];
let failLots = false;
let nextCardId = 1;

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (init?.method === "GET") return new Response(JSON.stringify({ id: 50, serial: "CL-000050" }));
  const body = JSON.parse(String(init?.body));
  calls.push({ path, body });
  if (init?.method === "PUT") {
    return new Response(JSON.stringify({ detail: "Not now." }), { status: failLots ? 500 : 200 });
  }
  const cards = (body.cards ?? body.cards_in).map(() => ({ id: nextCardId++ }));
  return new Response(JSON.stringify({ entry: { id: 90 + nextCardId }, cards, warnings: [] }));
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const lotChanges = () => calls.filter((call) => call.path.startsWith("/api/inventory/cards/"));

beforeEach(() => {
  calls = [];
  failLots = false;
  nextCardId = 1;
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(fakeServer));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("which purchases are a lot", () => {
  it("is several cards, counting the cards in a group", () => {
    expect(lotName(" TEST Vendor ", 2)).toBe("TEST Vendor");
    expect(lotName("TEST Vendor", 1)).toBe("");
    expect(countCards([{ description: "TEST base", price: "10", count: "40" }])).toBe(40);
  });
});

describe("New purchase", () => {
  const savePurchase = vi.fn();
  const buy = async (cards: number) => {
    render(<NewPurchaseModal v={{ role: "partner", savePurchase }} />);
    type("Vendor *", "TEST Vendor");
    for (let card = 1; card <= cards; card += 1) {
      if (card > 1) press("+ Add another card");
      type(`Card ${card} name`, `TEST card ${card}`);
      type(`Card ${card} price`, "5");
    }
    type("Card total on the receipt *", String(cards * 5));
    press("Save purchase");
    await waitFor(() => expect(calls).toHaveLength(1));
    return calls[0].body;
  };

  it("names the lot after the vendor", async () => {
    expect(await buy(2)).toMatchObject({ lot: "TEST Vendor", reference: "Purchase from TEST Vendor" });
  });

  it("keeps the vendor of a single card, without a lot", async () => {
    expect(await buy(1)).toMatchObject({ lot: "", reference: "Purchase from TEST Vendor" });
  });
});

describe("Trade", () => {
  const saveTrade = vi.fn();
  const trade = async () => {
    render(<TradeModal v={{ saveTrade }} />);
    type("Vendor *", "TEST Vendor");
    type("Our card 1 serial", "CL-000050");
    type("Our card 1 credit", "10");
    press("+ Add a new card");
    for (const card of [1, 2]) {
      type(`New card ${card} name`, `TEST card ${card}`);
      type(`New card ${card} value`, "5");
    }
    press("Save trade");
    await waitFor(() => expect(saveTrade).toHaveBeenCalled());
  };
  beforeEach(() => saveTrade.mockClear());

  it("puts the cards that came in in the vendor's lot", async () => {
    await trade();
    expect(lotChanges()).toEqual([
      { path: "/api/inventory/cards/1", body: { lot: "TEST Vendor" } },
      { path: "/api/inventory/cards/2", body: { lot: "TEST Vendor" } },
    ]);
    expect(saveTrade).toHaveBeenCalledWith(1, 2, "");
  });

  it("still counts as saved when only the lot fails", async () => {
    failLots = true;
    await trade();
    expect(saveTrade).toHaveBeenCalledWith(1, 2, expect.stringContaining("TEST Vendor lot"));
  });
});

describe("Show mode", () => {
  const openShow = () => {
    render(<ShowModeView v={{}} />);
    type("Show *", "TEST show");
    type("Cash in the box now *", "100");
    press("Open the show");
    press("Buy");
  };
  const buy = async (name: string, vendor?: string) => {
    const booked = calls.filter((call) => call.path.endsWith("/purchase")).length;
    if (vendor) type("Vendor", vendor);
    type("Card bought", name);
    type("Cash paid", "5");
    press("Book buy (show cash)");
    await screen.findByText(new RegExp(`Bought \\(${booked + 1},`));
    await screen.findByRole("button", { name: "Book buy (show cash)" });
  };
  const lots = () => calls.filter((call) => call.path.endsWith("/purchase")).map((call) => call.body.lot);

  it("makes a lot from the second card on, with the first one in it", async () => {
    openShow();
    await buy("TEST card 1", "TEST Vendor");
    expect(lotChanges()).toEqual([]);
    await buy("TEST card 2");
    await buy("TEST card 3", "test vendor");
    await buy("TEST card 4", "Somebody else");
    expect(lots()).toEqual(["", "TEST Vendor", "TEST Vendor", ""]);
    expect(lotChanges()).toEqual([{ path: "/api/inventory/cards/1", body: { lot: "TEST Vendor" } }]);
  });

  it("tries the first card again with the next one when its lot did not save", async () => {
    openShow();
    await buy("TEST card 1", "TEST Vendor");
    failLots = true;
    await buy("TEST card 2");
    expect(screen.getByRole("alert")).toHaveTextContent("The card is booked");
    failLots = false;
    await buy("TEST card 3");
    expect(lotChanges().map((call) => call.path)).toEqual(["/api/inventory/cards/1", "/api/inventory/cards/1"]);
  });
});
