// The screens of someone who may not see cost, profit or the bank (#582). The server leaves those figures out, so nothing
// may show an empty column, "$0.00" or "NaN" in their place. Every name, card and amount is made up.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NO_TAX } from "../../lib/salesTax";
import { setPermissions } from "../../lib/whoIsIn";
import { FinishedShow } from "../events/FinishedShow";
import { quietShow } from "../events/quietShow.testData";
import { RunningShow } from "../events/RunningShow";
import { ListingsOpen } from "../home/HomeStatsOpen";
import { SaboOperationsTab } from "../sabo/SaboOperationsTab";
import { SatTooLong } from "../sabo/SatTooLong";
import { CardDetails } from "./cards/CardDetails";
import { cardsCsv } from "./cards/cardsCsv";
import { CardTable } from "./cards/CardTable";
import type { CardRow } from "./cards/cardsApi";
import { NO_CHOICES } from "./cards/cardTableLogic";
import { cleanSettings } from "./cards/viewSettings";
import { ConsignmentTab } from "./consignment/ConsignmentTab";
import { InventoryDashboard } from "./dashboard/InventoryDashboard";
import { GradingTab } from "./grading/GradingTab";
import { LowValueTab } from "./lowValue/LowValueTab";
import { checkSale, emptyDraft, pileCard, saleCard } from "./showMode/saleLogic";
import type { OpenShow } from "./showMode/showModeLogic";

const SIX_PERCENT = { ...NO_TAX, state: "MI", percent: 6, shipping_taxed: false, shows_include_tax: true };
const SELLER = ["own", "see_team", "team", "see_cards", "see_mileage", "log_own", "sell"];
const LISTER = ["own", "see_team", "team", "see_cards", "see_mileage", "log_own", "edit_cards", "list_on_ebay"];

const CARD = {
  id: 5,
  serial: "CL-000005",
  description: "TEST card",
  status: "hold",
  group_count: 1,
  lot: "TEST lot",
  purchase_date: "2026-12-01",
  listed_price_cents: 4000,
  listed_date: null,
  sport: "Hockey",
  assigned_to: "",
  location: "",
  times_shown: 0,
} as CardRow;
const SOLD = { ...CARD, status: "sold", sale: { sold_date: "2026-12-20", price_cents: 4200 }, photos: [] };
const THEIR_CARD = {
  card_id: 6,
  serial: "CL-000006",
  description: "TEST theirs",
  state: "sold",
  listed_price_cents: null,
  lowest_price_cents: null,
  ended_date: null,
  sold: [{ sale_item_id: 1, sold_date: "2026-12-20" }],
};
const DEAL = { reach: "", due_date: null, notes: "", start_date: "2026-12-01", contact_id: 1, name: "TEST Owner" };
const PILE = { id: 3, name: "TEST their box", asking_price_cents: 200, left: 38, sold: 2, given_back: 0, lost: 1 };
const SUBMISSION = {
  id: 1,
  grader: "TEST",
  sent_date: "2026-12-01",
  expected_return: null,
  returned: 0,
  cards: [{ id: 5, serial: "CL-000005", description: "TEST card" }],
};

const ANSWERS: Record<string, unknown> = {
  "/api/inventory/summary": {
    cards_in_stock: 12,
    low_value: { cards: 300 },
    cards_listed: 3,
    listed_value_cents: 9900,
    listed_without_price: 0,
    sold_this_month: { cards: 4 },
    sell_through_percent: 25,
    average_days_to_sell: 9,
    next_grading_return: null,
    next_show: null,
    attention: { listed_too_long: 0, hold_unassigned: 0, at_grader: 0, whatnot_awaiting_payout: 0 },
    stock_by_age: [{ label: "0-30 d", cards: 12 }],
    recently_added: [{ id: 5, serial: "CL-000005", description: "TEST card" }],
  },
  "/api/inventory/cards": [CARD],
  "/api/inventory/cards/filter-choices": { ...NO_CHOICES, extra_fields: undefined },
  "/api/inventory/cards/5": SOLD,
  "/api/inventory/low-value": {
    pile_id: null,
    piles: [{ id: 2, name: "TEST box", asking_price_cents: 100, cards: 90, consignment: null }],
    cards: 300,
    sold: [{ month: "2026-12", cards: 10 }],
    idle_since: null,
    old_binders: [],
    moves: [
      {
        id: 1,
        kind: "binder",
        move_date: "2026-12-02",
        cards: -7,
        note: "",
        binder_serial: "CL-000009",
        binder_description: "TEST binder",
      },
    ],
  },
  "/api/consignments": {
    consignments: [{ ...DEAL, id: 1, direction: "in", cards: [THEIR_CARD], piles: [PILE] }],
    balances: [{ contact_id: 1, direction: "in" }],
    payments: [{ id: 1, contact_id: 1, direction: "in", paid_date: "2026-12-21", payment_method: "bank" }],
  },
  "/api/card-shows/1/results": {
    ...quietShow,
    show_id: 1,
    profit_cents: 1200,
    cash: undefined,
    table_fee: undefined,
    waiting_entries: undefined,
    money_to_arrive: undefined,
  },
  "/api/inventory/grading": { submissions: [SUBMISSION], without_details: [] },
  "/api/sabo/ebay-health": { connected: false, problem: null, at_risk: [] },
  "/api/sabo/shipping": { since: null, to_ship: [], shipped: [] },
  "/api/sabo/ebay-auto-end": { on: false, can_change: false },
  "/api/sabo/sat-too-long": [
    {
      purchase_date: "2025-01-01",
      lot: "TEST lot",
      card_ids: [5],
      cards: 1,
      words: "1 card hasn't sold",
      rows: [{ ...CARD, price_cents: null, owned: "Owned 700 days", suggestion: "List it" }],
    },
  ],
};

let asked: string[];
let sent: { path: string; body: unknown }[];

beforeEach(() => {
  asked = [];
  sent = [];
  setPermissions(SELLER);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      asked.push(path);
      if (init.method && init.method !== "GET") sent.push({ path, body: JSON.parse(String(init.body ?? "null")) });
      const body = ANSWERS[path.split("?")[0]] ?? [];
      return new Response(JSON.stringify(body), { status: 200, headers: { "X-Total-Count": "1" } });
    }),
  );
});
afterEach(() => {
  cleanup();
  setPermissions(undefined);
  vi.unstubAllGlobals();
});

const v = { inventoryChanged: vi.fn(), openInventory: vi.fn(), openEvents: vi.fn(), openBooks: vi.fn() } as never;

/** What the person can read: a hidden box doesn't count. */
function shown(): string {
  const copy = document.body.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[hidden]").forEach((each) => each.remove());
  return copy.textContent ?? "";
}

function expectNoFigure() {
  expect(shown()).not.toMatch(/NaN|undefined|null|\$0\.00|\bcosts? \$|profit|we paid|we keep|we owe|settled/i);
}

it("shows the dashboard without cost, profit, stock by sport or lots", async () => {
  render(<InventoryDashboard v={v} />);
  await screen.findByText("Cards in stock");
  expect(screen.getByText("kept by count")).toBeInTheDocument();
  expect(shown()).not.toMatch(/Cost in stock|Stock by sport|best and worst/);
  expectNoFigure();
});

it("shows the card table without the cost, in its columns, filters and file", async () => {
  render(<CardTable onImported={() => undefined} openLowValue={() => undefined} />);
  await screen.findByText("TEST card");
  expect(screen.queryByRole("columnheader", { name: /cost/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Columns" }));
  fireEvent.click(screen.getByRole("button", { name: /filter/i }));
  expect(screen.queryByLabelText("Total cost")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Lowest cost")).not.toBeInTheDocument();
  expect(asked.filter((path) => /cost/.test(path))).toEqual([]);
  expect(cardsCsv([CARD])).not.toMatch(/cost/i);
  expectNoFigure();
});

it("forgets a saved filter and column that ask for a cost, which the server refuses", () => {
  const filters = { cost_min_cents: 100, extra_field: "Paid", extra_contains: "5", listed_price_min_cents: 200 };
  const saved = { filters, columns: ["description", "cost_cents"], view: "hold" };
  const mine = cleanSettings(saved);
  expect([mine.filters.cost_min_cents, mine.filters.extra_field, mine.filters.extra_contains]).toEqual([
    null,
    null,
    null,
  ]);
  expect([mine.filters.listed_price_min_cents, mine.columns]).toEqual([200, ["description"]]);
  setPermissions([...SELLER, "see_cost"]);
  expect([cleanSettings(saved).filters.cost_min_cents, cleanSettings(saved).columns]).toEqual([100, saved.columns]);
});

it("shows a sold card's price, and nothing about what it cost or made", async () => {
  render(<CardDetails cardId={5} onClose={() => undefined} onSaved={() => undefined} spotOf={() => null} />);
  expect(await screen.findByText("Sold price")).toBeInTheDocument();
  expect(shown()).toContain("$42.00");
  expect(shown()).not.toMatch(/cost|after fees/i);
  expectNoFigure();
});

it("leaves the price out of a sold card when the server sends none, as for a traded card", async () => {
  const usual = ANSWERS["/api/inventory/cards/5"];
  ANSWERS["/api/inventory/cards/5"] = { ...SOLD, sale: { sold_date: "2026-12-20", price_cents: null } };
  render(<CardDetails cardId={5} onClose={() => undefined} onSaved={() => undefined} spotOf={() => null} />);
  expect(await screen.findByText("Sold date")).toBeInTheDocument();
  expect(screen.queryByText("Sold price")).not.toBeInTheDocument();
  expectNoFigure();
  ANSWERS["/api/inventory/cards/5"] = usual;
});

it("shows the low-value pile by count, and lets a lister pull a card out without a cost", async () => {
  setPermissions(LISTER);
  render(<LowValueTab v={v} />);
  await screen.findByText("Cards left");
  expect(shown()).toMatch(/90 cards, asking \$1\.00 each/);
  expect(shown()).toMatch(/Sold each month.*10 cards/);
  expect(shown()).not.toMatch(/on average/);
  expect(shown()).not.toMatch(/Their total cost|Average cost|Which lots they came from/);
  expectNoFigure();
  fireEvent.click(screen.getByRole("button", { name: "Pull a card out" }));
  expect(await screen.findByLabelText("Card title")).toBeInTheDocument();
  expect(screen.queryByLabelText("Card price")).not.toBeInTheDocument();
  expect(shown()).not.toMatch(/Still needs:.*cost/);
});

it("changes a consignment without the fee it doesn't know", async () => {
  setPermissions(LISTER);
  render(<ConsignmentTab v={v} />);
  await screen.findByText(/TEST theirs/);
  expect(shown()).toContain("2 cards sold. 1 card lost.");
  expect(screen.queryByRole("button", { name: "Copy statement" })).not.toBeInTheDocument();
  expectNoFigure();
  fireEvent.click(screen.getByRole("button", { name: "Change the deal" }));
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "TEST later" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({ path: "/api/consignments/1", body: { reach: "", due_date: null, notes: "TEST later" } });
});

it("shows cards at the grader, a run sheet and what sat too long without a cost", async () => {
  render(<GradingTab v={v} />);
  await screen.findByText("TEST card");
  expectNoFigure();
  cleanup();
  render(<SatTooLong />);
  fireEvent.click(await screen.findByRole("button", { name: /Show the cards/ }));
  expect(shown()).toContain("Not set");
  expect(screen.queryByRole("button", { name: "Open in Inventory" })).not.toBeInTheDocument();
  expectNoFigure();
  cleanup();
  render(<SaboOperationsTab openOperations={() => undefined} refreshTodos={() => undefined} />);
  await screen.findByText("TEST card");
  expect(asked.filter((path) => path.includes("cost_cents"))).toEqual([]);
  expectNoFigure();
});

const SHOW: OpenShow = {
  id: 1,
  client_id: "TEST-show-1",
  closed: false,
  state: "open",
  name: "TEST show",
  show_date: "2026-12-25",
  place: "",
  start_cash_cents: 10000,
  has_cash_box: true,
  lot: "TEST show",
  sales: [],
  drafts: [],
  tax_state: "",
  tax_place: "",
  tax: SIX_PERCENT,
};

it("runs a show without the buys, what should be in the box, or a button for costs", async () => {
  render(<RunningShow v={v} show={SHOW} update={async () => SHOW} offline={false} />);
  expect(await screen.findByText("Tax in it")).toBeInTheDocument();
  expect(shown()).not.toMatch(/Spent on buys|in the box|Show costs|Hide costs|NaN|undefined/);
  fireEvent.click(screen.getByRole("button", { name: "Finish event" }));
  fireEvent.change(screen.getByLabelText("Cash counted"), { target: { value: "120" } });
  expect(shown()).toContain("Count the cash in the box.");
  expect(shown()).not.toMatch(/should be|short|over\b|NaN/);
});

it("shows the listings on Home without what they cost", async () => {
  render(<ListingsOpen today="2026-12-26" inDates={null} />);
  expect(await screen.findByText("TEST card")).toBeInTheDocument();
  expect(shown()).toContain("$40.00");
  expect(shown()).not.toMatch(/cost|difference/i);
  expectNoFigure();
});

it("shows a manager what a show made, without the cash box, the table fee and the bookkeeping", async () => {
  setPermissions([...SELLER, "see_cost", "buy", "refund"]);
  render(<FinishedShow v={v} show={{ ...SHOW, state: "done", closed: true }} update={async () => SHOW} />);
  expect(await screen.findByLabelText("What the show made")).toBeInTheDocument();
  expect(shown()).toContain("before any table fee");
  expect(shown()).not.toMatch(/cash box|in the books|bookkeeping|which expense|NaN|undefined/i);
  expect(asked.filter((path) => path.includes("table-fees"))).toEqual([]);
});

it("splits one price as the server does for a seller: by asking price, and never by a cost", () => {
  const unpriced = saleCard({ ...CARD, listed_price_cents: null });
  const cards = [unpriced, unpriced, pileCard({ cards: 300 }, 5, "")];
  expect(cards.map((card) => [card.cost_cents, card.weight])).toEqual([
    [undefined, 1000],
    [undefined, 1000],
    [undefined, 500],
  ]);
  expect(checkSale({ ...emptyDraft(), cards, total: "25" }, SIX_PERCENT).shares).toEqual([1000, 1000, 500]);
});
