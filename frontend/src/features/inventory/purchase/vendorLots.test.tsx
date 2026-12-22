// Several cards bought from one vendor become a new numbered lot, on every screen that adds bought cards.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardShowPage } from "../../events/CardShowPage";
import { TradeModal } from "../trade/TradeModal";
import { NewPurchaseModal } from "./NewPurchaseModal";
import { countCards, isLot, nextLotName } from "./purchaseLogic";

let calls: { path: string; body: Record<string, unknown> }[] = [];
let failLots = false;
let lots: string[] = [];
let nextCardId = 1;
let show: { buys: { cards: { card_id: number }[]; cards_out: object[]; lot: string }[] } | null = null;

const SAVED = { at: "2026-12-22T15:00:00Z", changes: [], pile_count: 0, payment_method: "show_cash" };

/** Keeps the open card show and its buys, as the server does. */
function fakeShow(path: string, body: Record<string, unknown> | null): Response {
  const start = {
    id: 1,
    name: "TEST show",
    state: "open",
    show_date: "2026-12-22",
    expected_cash_cents: 0,
    sales: [],
    drafts: [],
  };
  show ??= { ...start, buys: [] };
  if (body && show && path.endsWith("/buys")) {
    const cards = (body.cards as object[]).map((card) => ({ ...card, card_id: nextCardId++ }));
    show = { ...show, buys: [...show.buys, { ...body, ...SAVED, cards, cards_out: [], lot: String(body.lot) }] };
  }
  return new Response(JSON.stringify(show));
}

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path.includes("/drafts/")) return new Response("null");
  if (path.startsWith("/api/names/") || path.endsWith("/waiting")) return new Response("[]");
  if (path.endsWith("/filter-choices")) return new Response(JSON.stringify({ lots }));
  if (path.startsWith("/api/card-shows") && init?.method === "GET") return fakeShow(path, null);
  if (init?.method === "GET") {
    const card = { id: 50, serial: "CL-000050", description: "TEST ours", cost_cents: 700, group_count: 1, lot: "" };
    return new Response(JSON.stringify([{ ...card, listed_price_cents: null }]));
  }
  const body = JSON.parse(String(init?.body));
  calls.push({ path, body });
  if (path.startsWith("/api/card-shows")) return fakeShow(path, body);
  if (init?.method === "PUT") {
    const cardId = Number(path.split("/").at(-1));
    const moved = show?.buys.find((buy) => buy.cards[0].card_id === cardId);
    if (moved && !failLots) moved.lot = String(body.lot);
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
  lots = [""];
  nextCardId = 1;
  show = null;
  localStorage.clear();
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

describe("Trade", () => {
  const saveTrade = vi.fn();
  const trade = async () => {
    render(<TradeModal v={{ saveTrade }} />);
    type("Vendor *", "TEST Vendor");
    type("Our cards going out *", "test ours");
    fireEvent.click(await screen.findByRole("option", { name: /TEST ours/ }));
    type("CL-000050 credit", "10");
    press("+ Add a new card");
    for (const card of [1, 2]) {
      type(`New card ${card} name`, `TEST card ${card}`);
      type(`New card ${card} value`, "5");
    }
    press("A collector");
    press("Save trade");
    await waitFor(() => expect(saveTrade).toHaveBeenCalled());
  };
  beforeEach(() => saveTrade.mockClear());

  it("puts the cards that came in in the vendor's lot", async () => {
    await trade();
    expect(lotChanges()).toEqual([
      { path: "/api/inventory/cards/1", body: { lot: "TEST Vendor Purchase 1" } },
      { path: "/api/inventory/cards/2", body: { lot: "TEST Vendor Purchase 1" } },
    ]);
    expect(saveTrade).toHaveBeenCalledWith(1, 2, false, "The new cards are in the lot TEST Vendor Purchase 1.");
  });

  it("still counts as saved when only the lot fails", async () => {
    failLots = true;
    await trade();
    expect(saveTrade).toHaveBeenCalledWith(
      1,
      2,
      false,
      expect.stringContaining("did not go in the TEST Vendor Purchase 1 lot"),
    );
  });
});

describe("A card show", () => {
  const openShow = async () => {
    render(<CardShowPage v={{}} showId={1} />);
    fireEvent.click(await screen.findByRole("button", { name: "Buy" }));
  };
  const buy = async (name: string, vendor?: string) => {
    const booked = calls.filter((call) => call.path.endsWith("/buys")).length;
    if (vendor) type("Vendor", vendor);
    type("Card bought 1", name);
    type("What we pay, for everything", "5");
    press("Buy for $5.00");
    await screen.findByText(new RegExp(`^Everything so far \\(${booked + 1}\\)`));
    await waitFor(() => expect(screen.queryByText("Booking…")).toBeNull());
  };
  const lotsSent = () => calls.filter((call) => call.path.endsWith("/buys")).map((call) => call.body.lot);

  it("puts everything from one vendor in one lot, from the second card on", async () => {
    await openShow();
    await buy("TEST card 1", "TEST Vendor");
    expect(lotChanges()).toEqual([]);
    await buy("TEST card 2");
    lots = ["TEST Vendor Purchase 1"]; // the server has it now
    await buy("TEST card 3", "test vendor");
    await buy("TEST card 4", "Somebody else");
    expect(lotsSent()).toEqual(["", "TEST Vendor Purchase 1", "TEST Vendor Purchase 1", ""]);
    expect(lotChanges()).toEqual([{ path: "/api/inventory/cards/1", body: { lot: "TEST Vendor Purchase 1" } }]);
  });

  it("tries the first card again with the next one when its lot did not save", async () => {
    await openShow();
    await buy("TEST card 1", "TEST Vendor");
    failLots = true;
    await buy("TEST card 2");
    expect(screen.getByRole("alert")).toHaveTextContent("It is booked");
    failLots = false;
    await buy("TEST card 3");
    expect(lotChanges().map((call) => call.path)).toEqual(["/api/inventory/cards/1", "/api/inventory/cards/1"]);
  });
});
