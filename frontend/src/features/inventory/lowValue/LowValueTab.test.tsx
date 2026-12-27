import { MICHIGAN_ON_DAY } from "../../../test/michiganTax";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SlowStock, SoldPrices } from "./PileFacts";
import { LowValueTab } from "./LowValueTab";
import type { LowValueCards } from "./lowValueApi";
import type { Lot } from "../../performance/performanceApi";
import { NO_FILTERS } from "../cards/cardTableLogic";
import { LowValueRow } from "./LowValueRow";
import {
  alreadyInBooksWarning,
  averageCost,
  costOf,
  mostItCanCost,
  parseCards,
  showsPile,
  startingCost,
  takeOutNote,
} from "./lowValueLogic";

const POOL = {
  cards: 1000,
  cost_cents: 5000,
  no_lot_cents: 3000,
  sold: [],
  idle_since: null,
  old_binders: [],
  books: { inventory_account_cents: 9000, cards_cost_cents: 2000, difference_cents: 2000 },
  moves: [
    {
      id: 3,
      kind: "added",
      move_date: "2026-12-01",
      cards: 1000,
      cost_cents: 5000,
      note: "TEST collection",
      lot: "",
      show_id: null,
      binder_serial: null,
      binder_description: null,
      entry_status: null,
    },
  ],
} satisfies LowValueCards;

const LOT: Lot = {
  lot: "TEST lot",
  bought_on: "2026-12-01",
  cards_sold: 0,
  cards_lost: 0,
  cards_in_stock: 1,
  cost_cents: 10000,
  logged_paid_cents: 8000,
  grading_cents: 0,
  low_value_worth_cents: 0,
  part_of: null,
  part_of_bought_cents: null,
  low_value_cost_cents: 2000,
  low_value_cards: 40,
  received_cents: 0,
  in_stock_cost_cents: 8000,
  listed_value_cents: 0,
  paid_back_on: null,
  sales_missing: 0,
};

describe("low-value sums", () => {
  it("starts a card's cost at the average of its lot, or leaves it to be typed", () => {
    expect([startingCost(POOL, LOT), startingCost(POOL, null)]).toEqual([50, 5]);
    expect(startingCost(POOL, { ...LOT, low_value_cards: null })).toBeNull();
    expect(startingCost({ ...POOL, cards: 1 }, LOT)).toBe(5000);
    expect([mostItCanCost(POOL, LOT), mostItCanCost(POOL, null)]).toEqual([2000, 3000]);
  });

  it("shows the pile in the database with no filter, or with only one lot", () => {
    const lots = (...lot: string[]) => ({ ...NO_FILTERS, lot });
    expect([showsPile("in_stock", "", NO_FILTERS), showsPile("all", "", lots("A"))]).toEqual([true, true]);
    expect([showsPile("sold", "", NO_FILTERS), showsPile("all", "ruth", NO_FILTERS)]).toEqual([false, false]);
    expect(showsPile("all", "", lots("A", "B"))).toBe(false);
    expect(showsPile("all", "", { ...lots("A"), sport: ["Golf"] })).toBe(false);
  });

  it("takes cards out at the average cost, and the last ones take the rest", () => {
    expect(costOf({ cards: 3, cost_cents: 100 }, 1)).toBe(33);
    expect(costOf({ cards: 3, cost_cents: 100 }, 3)).toBe(100);
    expect(averageCost(POOL)).toBe("5.0¢");
    expect(averageCost({ cards: 0, cost_cents: 0 })).toBe("—");
  });

  it("reads a typed count, and refuses anything else", () => {
    expect([parseCards("10,000"), parseCards("0"), parseCards("a few"), parseCards("")]).toEqual([
      10000,
      null,
      null,
      null,
    ]);
    expect(takeOutNote(POOL, 1001)).toEqual({ ok: false, text: "Only 1,000 are left." });
  });

  it("warns when the books have no room for a cost said to be in them", () => {
    expect(alreadyInBooksWarning(POOL.books, 2000)).toBe("");
    expect(alreadyInBooksWarning(POOL.books, 2001)).toContain("$20.00");
    expect(alreadyInBooksWarning({ ...POOL.books, difference_cents: -500 }, 100)).toContain("$0.00");
  });
});

describe("low-value cards tab", () => {
  let sent: { path: string; method: string; body: unknown }[] = [];
  const inventoryChanged = vi.fn();
  beforeEach(() => {
    sent = [];
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (path.startsWith("/api/inventory/low-value/count?")) {
        return new Response(JSON.stringify({ cards: 1000, cost_cents: 5000 }));
      }
      if (path.startsWith("/api/business/sales-tax/on/")) return new Response(JSON.stringify(MICHIGAN_ON_DAY));
      if (path === "/api/performance/lots") return new Response(JSON.stringify([LOT]));
      if (init.method === "GET") return new Response(JSON.stringify(POOL));
      sent.push({ path, method: init.method!, body: init.body ? JSON.parse(String(init.body)) : null });
      return new Response(
        JSON.stringify({ ...POOL.moves[0], binder_serial: "CL-000009", card_id: 9, serial: "CL-000009" }),
      );
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const open = async (role = "approver") => {
    render(<LowValueTab v={{ role, canPost: role === "approver", inventoryChanged }} />);
    await screen.findByText("1,000");
  };
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("asks whether the cost is in the books before it adds cards", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add cards" }));
    type(/How many cards/, "10,000");
    type(/Total cost/, "500");
    const save = screen.getByRole("button", { name: "Add the cards" });
    expect(save).toBeDisabled();
    type(/in the books already/, "in_books");
    expect(screen.getByText(/month end will not match/)).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ cards: 10000, cost_cents: 50000, payment: null });
  });

  it("corrects cards that were added before, and leaves how they were paid alone", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Change Added: TEST collection" }));
    type(/How many cards/, "1,200");
    fireEvent.click(screen.getByRole("button", { name: "Save the changes" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "PUT", path: "/api/inventory/low-value/moves/3" });
    expect(sent[0].body).toMatchObject({ cards: 1200, cost_cents: 5000, keep_payment: true, payment: null });
  });

  it("makes a binder, and shows its cost first", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Make a binder to sell" }));
    type(/Cards in it/, "200");
    expect(screen.getByText("Their cost: $10.00")).toBeInTheDocument();
    type(/Name/, "TEST binder");
    fireEvent.click(screen.getByRole("button", { name: "Make the binder" }));
    await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("CL-000009 is in the inventory, ready to sell."));
    expect(sent[0].body).toMatchObject({ cards: 200, description: "TEST binder", lot: "" });
  });

  it("leaves a partner's giveaway as a draft", async () => {
    await open("partner");
    fireEvent.click(screen.getByRole("button", { name: "Give some away" }));
    type(/Cards given away/, "25");
    fireEvent.click(screen.getByRole("button", { name: "Save the giveaway" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ cards: 25, post_now: false }));
  });

  it("says what to do first while it is empty", async () => {
    vi.stubGlobal("fetch", async (path: string) =>
      path === "/api/performance/lots"
        ? new Response("[]")
        : new Response(JSON.stringify({ ...POOL, cards: 0, cost_cents: 0, moves: [] })),
    );
    render(<LowValueTab v={{ role: "approver", canPost: true, inventoryChanged }} />);
    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add cards" }));
    expect(screen.queryByText(/Nothing here yet/)).toBeNull();
    expect(screen.getByLabelText(/How many cards/)).toBeInTheDocument();
  });

  const pullOut = async () => {
    await open();
    await screen.findByText("40 cards");
    fireEvent.click(screen.getByRole("button", { name: "Pull a card out" }));
  };

  it("logs one card on its own, at the average cost of its lot", async () => {
    await pullOut();
    const save = screen.getByRole("button", { name: "Log the card" });
    type(/Which lot/, "TEST lot");
    expect(screen.getByLabelText("Card price")).toHaveValue("0.50");
    type(/Card title/, "TEST Rookie");
    type(/Card player/, "TEST Player");
    expect(save).toBeDisabled();
    type(/Card sport/, "Golf");
    type(/Card price/, "20.01");
    expect(screen.getByText(/Only \$20.00 is left/)).toBeInTheDocument();
    expect(save).toBeDisabled();
    type(/Card price/, "3");
    fireEvent.click(save);
    await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("CL-000009 is in the inventory now."));
    expect(sent[0]).toMatchObject({
      path: "/api/inventory/low-value/cards",
      body: { lot: "TEST lot", sale: null, card: { description: "TEST Rookie", price_cents: 300, sport: "Golf" } },
    });
  });

  it("logs a card and saves its sale in one go, with only a title", async () => {
    await pullOut();
    type(/Card title/, "TEST Rookie");
    fireEvent.click(screen.getByLabelText(/sold already/));
    const save = screen.getByRole("button", { name: "Log it and save the sale" });
    expect(save).toBeDisabled();
    type(/Sold for/, "5");
    type(/^Buyer \*/, "TEST Buyer");
    expect(await screen.findByText(/The buyer pays \$5.30, \$0.30 of it sales tax/)).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({
      lot: "",
      card: { price_cents: 5 },
      sale: { price_cents: 500, payment_method: "show_cash", buyer_state: "MI", post_now: true },
    });
  });

  it("is a row in the inventory database, for the whole pile or one lot", async () => {
    const openTab = vi.fn();
    const { rerender } = render(<LowValueRow lot="" changes={0} open={openTab} />);
    fireEvent.click(await screen.findByRole("button", { name: /1,000 left, \$50.00/ }));
    expect(openTab).toHaveBeenCalled();
    rerender(<LowValueRow lot="TEST lot" changes={0} open={openTab} />);
    expect(await screen.findByText("40 cards, $20.00 of this lot's cost")).toBeInTheDocument();
  });

  it("asks what happened to missing cards, and books nothing before that", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "I counted the pile" }));
    type(/Cards you counted/, "900");
    expect(await screen.findByText("100 are missing.")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save the count" });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/They're gone.*\$5.00/));
    fireEvent.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      path: "/api/inventory/low-value/count",
      body: { counted: 900, are_gone: true, post_now: true },
    });
  });

  it("only corrects the number when there are more cards than expected", async () => {
    await open("partner");
    fireEvent.click(screen.getByRole("button", { name: "I counted the pile" }));
    type(/Cards you counted/, "1,200");
    expect(await screen.findByText("200 more than expected.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save the count" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ counted: 1200, are_gone: false, post_now: false }));
  });

  it("shows what they sell for, and says when they don't move", () => {
    const pool = {
      ...POOL,
      sold: [
        { month: "2026-11", cards: 10, price_cents: 500 },
        { month: "2026-12", cards: 90, price_cents: 700 },
      ],
      idle_since: "2026-08-01",
      old_binders: ["CL-000009"],
    };
    render(
      <>
        <SlowStock pool={pool} />
        <SoldPrices pool={pool} />
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "since 2026-08-01. Binders still here after 90 days: CL-000009",
    );
    expect(screen.getByText(/12.0¢ a card on average/)).toBeInTheDocument();
    expect(screen.getByText("November 2026").closest("tr")).toHaveTextContent("50.0¢ each");
  });

  it("takes cards out of the pile that is open, and never out of the one before it", async () => {
    const box = { id: 7, name: "TEST dollar box", asking_price_cents: 100, cards: 50, cost_cents: 2000 };
    const answers: Record<string, unknown> = {
      "/api/inventory/low-value": { ...POOL, pile_id: null, piles: [box] },
      "/api/inventory/low-value?pile_id=7": { ...POOL, ...box, pile_id: 7, piles: [box], moves: [] },
      "/api/performance/lots": [LOT],
    };
    let arrive = () => {};
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (path.endsWith("pile_id=7") && sent.length === 0) await new Promise<void>((done) => (arrive = done));
      if (init.method !== "GET") sent.push({ path, method: init.method!, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(answers[path] ?? POOL.moves[0]));
    });
    await open();
    fireEvent.click(screen.getByRole("button", { name: /TEST dollar box/ }));
    expect(screen.queryByRole("button", { name: "Give some away" })).toBeNull(); // its cards aren't here yet
    arrive();
    fireEvent.click(await screen.findByRole("button", { name: "Give some away" }));
    type(/Cards given away/, "51");
    expect(screen.getByText("Only 50 are left.")).toBeInTheDocument();
    type(/Cards given away/, "10");
    expect(screen.getByText("Their cost: $4.00")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save the giveaway" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ cards: 10, pile_id: 7 }));
  });

  it("asks no cost for someone else's pile, and only offers what can be done with it", async () => {
    const consignment = { name: "TEST Mike", direction: "in", fee_basis_points: 2000, fee_per_card_cents: null };
    const box = { id: 7, name: "TEST their box", asking_price_cents: 50, cards: 200, cost_cents: 0, consignment };
    const answers: Record<string, unknown> = {
      "/api/inventory/low-value": { ...POOL, pile_id: null, piles: [box] },
      "/api/inventory/low-value?pile_id=7": { ...POOL, ...box, pile_id: 7, piles: [box] },
      "/api/performance/lots": [LOT],
    };
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (init.method !== "GET") sent.push({ path, method: init.method!, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(answers[path] ?? POOL.moves[0]));
    });
    const row = render(<LowValueRow lot="" changes={0} open={() => undefined} />);
    expect(await screen.findByText("1,000 left, $50.00")).toBeInTheDocument(); // theirs isn't our stock
    row.unmount();
    await open();
    fireEvent.click(screen.getByRole("button", { name: /TEST their box.*200 cards, of TEST Mike/ }));
    expect(await screen.findByText(/These belong to TEST Mike/)).toBeInTheDocument();
    expect(screen.queryByText("Their total cost")).toBeNull();
    for (const name of ["Pull a card out", "Make a binder to sell", "Give some away", "Lost or thrown away"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add cards" }));
    type(/How many cards/, "30");
    fireEvent.click(screen.getByRole("button", { name: "Add the cards" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ cards: 30, cost_cents: 0, payment: null, pile_id: 7 }));
  });

  it("asks before it undoes a change", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Undo Added: TEST collection" }));
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Yes, undo" }));
    await waitFor(() =>
      expect(sent).toEqual([{ path: "/api/inventory/low-value/moves/3", method: "DELETE", body: null }]),
    );
  });
});
