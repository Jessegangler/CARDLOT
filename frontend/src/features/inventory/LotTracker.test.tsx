import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lot, Sale } from "../performance/performanceApi";
import type { CardRow } from "./cards/cardsApi";
import { LotTracker } from "./LotTracker";
import { withSales } from "./lots/lotCardsLogic";

const lot = (name: string): Lot => ({
  lot: name,
  bought_on: "2026-04-30",
  cards_sold: 1,
  cards_lost: 0,
  cards_in_stock: 1,
  cost_cents: 3000,
  logged_paid_cents: 3000,
  low_value_cost_cents: 0,
  low_value_cards: null,
  received_cents: 1500,
  in_stock_cost_cents: 2000,
  listed_value_cents: 4500,
  paid_back_on: null,
  sales_missing: 0,
});
const card = (id: number, lotName: string, changes: Partial<CardRow> = {}): CardRow => ({
  id,
  serial: `CL-00000${id}`,
  description: `TEST card ${id}`,
  status: "listed",
  cost_cents: 2000,
  group_count: 1,
  lot: lotName,
  purchase_date: "2026-04-30",
  listed_price_cents: 4500,
  listed_date: null,
  sport: "Hockey",
  assigned_to: "",
  location: "",
  times_shown: 0,
  ...changes,
});
const sale = (cardId: number, price: number, profit: number) =>
  ({ card_id: cardId, price_cents: price, profit_cents: profit }) as Sale;

const CARDS = [
  card(1, "TEST Schultz"),
  card(2, "TEST Schultz", { status: "sold", cost_cents: 1000, listed_price_cents: null }),
  card(3, "TEST Curveball"),
];

const PILE = { cards: 50, cost_cents: 5000, no_lot_cents: 5000, books: {}, moves: [] };

let cardsStatus = 200;
let lots: Lot[] = [];
let sent: { path: string; body: unknown }[] = [];
const inventoryChanged = vi.fn();

const lotButton = (name: string) => screen.getByRole("button", { name });
const action = (name: string) => screen.getByRole("button", { name });

describe("lot tracker", () => {
  beforeEach(async () => {
    cardsStatus = 200;
    sent = [];
    lots = [lot("TEST Schultz"), lot("TEST Curveball")];
    vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
      const url = new URL(path, "http://test");
      if (init.method === "PUT") {
        sent.push({ path, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ saved: true }));
      }
      if (url.pathname === "/api/inventory/low-value") return new Response(JSON.stringify(PILE));
      if (url.pathname === "/api/performance/lots") {
        return new Response(JSON.stringify(lots));
      }
      if (url.pathname === "/api/performance/sales") return new Response(JSON.stringify([sale(2, 1650, 500)]));
      if (cardsStatus !== 200) return new Response(JSON.stringify({ detail: "Please sign in." }), { status: 401 });
      const found = CARDS.filter((one) => one.lot === url.searchParams.get("lot"));
      return new Response(JSON.stringify(found), { headers: { "X-Total-Count": String(found.length) } });
    });
    render(<LotTracker v={{ openBooks: () => {}, inventoryChanged, role: "approver" }} />);
    await screen.findByRole("button", { name: "TEST Schultz" });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("highlights a lot when clicked, and takes it off when clicked again", () => {
    expect(action("Open these cards")).toBeDisabled();
    fireEvent.click(lotButton("TEST Schultz"));
    expect(lotButton("TEST Schultz")).toHaveAttribute("aria-pressed", "true");
    expect(action("Open these cards")).toBeEnabled();
    fireEvent.click(lotButton("TEST Schultz").closest("tr")!);
    expect(lotButton("TEST Schultz")).toHaveAttribute("aria-pressed", "false");
    expect(action("Open these cards")).toBeDisabled();
  });

  it("opens every card of the highlighted lot, sold ones too, and no others", async () => {
    fireEvent.click(lotButton("TEST Schultz"));
    fireEvent.click(action("Open these cards"));
    const sold = (await screen.findByText(/TEST card 2/)).closest("tr")!;
    expect(sold).toHaveTextContent("$16.50");
    expect(sold).toHaveTextContent("$5.00");
    expect(screen.getByText(/TEST card 1/).closest("tr")).toHaveTextContent("$45.00");
    expect(screen.queryByText(/TEST card 3/)).toBeNull();
    fireEvent.click(action("Close"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(lotButton("TEST Schultz")).toHaveAttribute("aria-pressed", "true");
  });

  it("compares two highlighted lots, each with its own list", async () => {
    fireEvent.click(lotButton("TEST Schultz"));
    expect(action("Compare lots")).toBeDisabled();
    fireEvent.click(lotButton("TEST Curveball"));
    fireEvent.click(action("Compare lots"));
    await screen.findByText(/TEST card 3/);
    const lists = screen.getAllByRole("group");
    expect(lists).toHaveLength(2);
    expect(within(lists[0]).getByText(/TEST card 1/)).toBeInTheDocument();
    expect(within(lists[0]).queryByText(/TEST card 3/)).toBeNull();
    expect(within(lists[1]).getByText(/TEST card 3/)).toBeInTheDocument();
  });

  it("keeps the lots in use while the lists are open, and closes the lists with the last highlight", async () => {
    fireEvent.click(lotButton("TEST Schultz"));
    fireEvent.click(action("Open these cards"));
    fireEvent.click(lotButton("TEST Curveball"));
    expect(await screen.findByText(/TEST card 3/)).toBeInTheDocument();
    fireEvent.click(action("Clear"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(lotButton("TEST Schultz"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("takes what was paid for the whole lot, and puts what the logged cards don't cover in low-value cards", async () => {
    const type = (label: RegExp, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(action("What did you pay for it?")).toBeDisabled();
    fireEvent.click(lotButton("TEST Curveball"));
    fireEvent.click(action("What did you pay for it?"));
    type(/whole lot/, "20");
    expect(screen.getByText(/already cost \$30.00, more than that/)).toBeInTheDocument();
    expect(action("Save")).toBeDisabled();
    type(/whole lot/, "100");
    expect(screen.getByLabelText(/Low-value part/)).toHaveValue("70.00");
    type(/Low-value part/, "50");
    expect(screen.getByLabelText(/whole lot/)).toHaveValue("80.00");
    lots = [{ ...lot("TEST Curveball"), cost_cents: 8000, low_value_cost_cents: 5000 }];
    fireEvent.click(action("Save"));
    expect(await screen.findByTitle("$30 on logged cards, $50 in low-value cards")).toBeInTheDocument();
    expect(sent).toEqual([
      { path: "/api/inventory/low-value/lots", body: { lot: "TEST Curveball", cost_cents: 5000, cards: null } },
    ]);
    expect(inventoryChanged).toHaveBeenCalledWith(
      "You paid $80.00 for TEST Curveball, $50.00 of it in low-value cards.",
    );
    fireEvent.click(action("Pull a card out"));
    expect(screen.getByRole("dialog", { name: "Pull a card out" })).toBeInTheDocument();
  });

  it("Clear takes every highlight off", () => {
    fireEvent.click(lotButton("TEST Schultz"));
    fireEvent.click(lotButton("TEST Curveball"));
    fireEvent.click(action("Clear"));
    expect(screen.queryAllByRole("button", { pressed: true, name: /^TEST/ })).toHaveLength(0);
  });

  it("shows the reason when the cards can't be loaded", async () => {
    cardsStatus = 401;
    fireEvent.click(lotButton("TEST Schultz"));
    fireEvent.click(action("Open these cards"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Please sign in."));
  });
});

describe("cards with their sales", () => {
  it("adds up several sales from one group of cards", () => {
    const [group, unsold] = withSales([card(1, "A"), card(2, "A")], [sale(1, 500, 100), sale(1, 700, -50)]);
    expect(group.sold).toEqual({ price_cents: 1200, profit_cents: 50 });
    expect(unsold.sold).toBeNull();
  });
});
