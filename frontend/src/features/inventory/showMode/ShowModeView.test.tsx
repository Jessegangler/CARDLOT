import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShowModeView } from "./ShowModeView";

const show = {
  id: 4,
  client_id: "opened-elsewhere",
  closed: false,
  name: "TEST show",
  show_date: "2026-12-22",
  counted_cash_cents: null as number | null,
  start_cash_cents: 10000,
  expected_cash_cents: 10000,
  sales: [] as unknown[],
  buys: [] as unknown[],
};
const judge = {
  id: 9,
  serial: "CL-000009",
  description: "TEST Judge",
  status: "listed",
  cost_cents: 1000,
  group_count: 1,
  listed_price_cents: 1200,
};
const trout = { ...judge, id: 10, serial: "CL-000010", description: "TEST Trout", status: "hold", cost_cents: 300 };
const searched = (path: string) => new URL(path, "http://x").searchParams.get("search")?.toLowerCase() ?? "";

/** What the server keeps of a buy, the cards splitting its price evenly. */
function savedBuy(body: Record<string, unknown>) {
  const cards = body.cards as { description: string }[];
  const payment = body.payment as { method: string };
  return {
    client_id: body.client_id,
    vendor: body.vendor,
    description: cards.length === 1 ? cards[0].description : `${cards.length} cards`,
    price_cents: body.total_cents,
    payment_method: payment.method,
    cards: cards.map(({ description }) => ({ card_id: description.length, description, price_cents: 0 })),
    cards_out: [] as object[],
    lot: body.lot,
    entry_id: 5,
  };
}

/** What the server keeps of a sale. */
function savedSale(body: Record<string, unknown>) {
  const cards = body.cards as { card_id: number | null; count: number; paid_cents: number | null }[];
  const lines = cards.map(({ card_id, count, paid_cents }) => {
    if (card_id === null) {
      const description = "Low-value cards";
      return { card_id, serial: "", description, count, price_cents: 0, was_listed: false, paid_cents };
    }
    const { serial, description, status } = card_id === 9 ? judge : trout;
    return { card_id, serial, description, count: 1, price_cents: 0, was_listed: status === "listed", paid_cents };
  });
  const { client_id, payment_method, total_cents } = body;
  return { client_id, payment_method, total_cents, tax_cents: 0, lines };
}
let open: typeof show | null;
/** The show that was closed last. */
let closed: typeof show | null = null;
/** Closed shows with drafts for Jesse. */
let waiting: object[] = [];
let failOnce = false;
let calls: { path: string; body: Record<string, unknown> }[] = [];

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path.includes("/by-serial/")) return new Response(JSON.stringify(path.endsWith("CL-000009") ? judge : trout));
  if (path.startsWith("/api/names/")) return new Response("[]");
  if (path === "/api/inventory/cards/filter-choices")
    return new Response(JSON.stringify({ lots: ["TEST Dealer Purchase 1"] }));
  if (path === "/api/inventory/low-value") return new Response(JSON.stringify({ cards: 1000, cost_cents: 5000 }));
  if (path.startsWith("/api/inventory/cards")) {
    const found = [judge, trout].filter((card) => card.description.toLowerCase().includes(searched(path)));
    return new Response(JSON.stringify(found));
  }
  if (init?.method === "DELETE") {
    calls.push({ path, body: {} });
    open = { ...show, sales: [] };
  }
  if (path.endsWith("/waiting")) return new Response(JSON.stringify(waiting));
  if (path.endsWith("/post-all")) {
    calls.push({ path, body: {} });
    waiting = [];
    return new Response("[]");
  }
  if (path.endsWith("/last")) {
    return new Response(JSON.stringify(closed && { show: closed, profit_cents: -250, left_out: 40 }));
  }
  if (!init?.body) return new Response(JSON.stringify(open));
  const body = JSON.parse(String(init.body));
  calls.push({ path, body });
  if (failOnce) {
    failOnce = false;
    return new Response(JSON.stringify({ detail: "Not now." }), { status: 500 });
  }
  if (path.endsWith("/sales")) {
    open = { ...show, sales: [...(open?.sales ?? []), savedSale(body)] };
  } else if (path.endsWith("/buys")) {
    open = { ...show, buys: [...(open?.buys ?? []), savedBuy(body)] };
  } else if (path.endsWith("/trades")) {
    const buy = savedBuy({
      ...body,
      cards: body.cards_in,
      total_cents: body.cash_paid_cents,
      payment: { method: "show_cash" },
    });
    const cards_out = [{ serial: judge.serial, description: judge.description, was_listed: true }];
    open = { ...show, buys: [{ ...buy, cards_out }] };
  } else if (path.endsWith("/close")) {
    closed = { ...show, sales: open?.sales ?? [], closed: true, counted_cash_cents: Number(body.counted_cash_cents) };
    open = null;
  } else if (path.endsWith("/open-again")) {
    open = closed && { ...closed, closed: false };
    closed = null;
  } else if (path.startsWith("/api/card-shows")) open = { ...show, client_id: String(body.client_id) };
  return new Response(JSON.stringify(open));
}

beforeEach(() => {
  open = show;
  closed = null;
  waiting = [];
  calls = [];
  failOnce = false;
  vi.stubGlobal("fetch", vi.fn(fakeServer));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("picks up the show another device opened, wraps it up, and opens it again", async () => {
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Done, wrap it up");
  type("Cash counted", "98.50");
  expect(screen.getByRole("status").textContent).toMatch(/^\$1.50 short/);
  press("Close the show");
  await screen.findByRole("heading", { name: "TEST show is closed" });
  expect(calls).toEqual([{ path: "/api/card-shows/4/close", body: { counted_cash_cents: 9850 } }]);
  expect(screen.getByText(/loss on what we sold, without 40 cards/)).toBeTruthy();
  expect(screen.getByText(/Counted \$98.50: \$1.50 short/)).toBeTruthy();
  press("Open again");
  await screen.findByRole("heading", { name: "TEST show" });
  expect(calls[1].path).toBe("/api/card-shows/4/open-again");
});

it("shows the totals of the show, by way of paying", async () => {
  const sale = { payment_method: "show_cash", total_cents: 1060, tax_cents: 60, lines: [] };
  const sales = [sale, sale, { ...sale, payment_method: "venmo", total_cents: 530, tax_cents: 30 }];
  const buy = savedBuy({ client_id: "b1", cards: [{ description: "TEST A" }], total_cents: 2000, payment: {} });
  const trade = { ...buy, client_id: "b2", price_cents: 500, received_cents: 0, cards_out: [judge, trout] };
  const buys = [{ ...buy, payment_method: "zelle" }, trade];
  closed = { ...show, sales: sales.map((one, index) => ({ ...one, client_id: `s${index}` })), buys, closed: true };
  open = null;
  render(<ShowModeView v={{}} />);
  await screen.findByText("0 cards sold, 1 card bought, 2 traded away for 1. Paid for buys: $20.00 Zelle.");
  const totals = await screen.findByLabelText("The show so far");
  const shown = [...totals.querySelectorAll("div")].map((box) => box.textContent);
  expect(shown).toEqual([
    "3 sales$26.50",
    "Cash$21.20",
    "Venmo$5.30",
    "Tax in it$1.50",
    "Spent on buys$20.00",
    "Cards traded2 out, 1 in",
    "Cash paid in trades$5.00",
    "Cash from trades$0.00",
    "Should have been in the box$100.00",
  ]);
});

/** Types in the search box and presses Enter once the card is offered. */
async function add(text: string, description: string) {
  type("Find a card", text);
  await screen.findByRole("option", { name: new RegExp(description) });
  fireEvent.keyDown(screen.getByLabelText("Find a card"), { key: "Enter" });
}
const TOTAL = "What the buyer pays, for everything";
const sent = () => calls.filter((call) => call.path.endsWith("/sales")).map((call) => call.body);

it("sells several cards for one price from the keyboard, and is ready for the next buyer at once", async () => {
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  await add("trout", "TEST Trout");
  fireEvent.keyDown(screen.getByLabelText("Find a card"), { key: "Enter" });
  expect(screen.getByLabelText(TOTAL)).toHaveFocus();
  type(TOTAL, "15");
  expect(screen.getByLabelText("Price of CL-000009")).toHaveAttribute("placeholder", "$7.50");
  screen.getByText(/a loss after tax/); // $7.50 for the card that cost $10
  press("Hide costs");
  expect(screen.queryByText(/cost \$/)).toBeNull();
  type("Cash they hand over", "20");
  screen.getByText("Change $5.00");
  fireEvent.keyDown(screen.getByLabelText(TOTAL), { key: "Enter" });
  expect(screen.getByLabelText(TOTAL)).toHaveValue("");
  expect(screen.getByLabelText("Find a card")).toHaveFocus();
  await screen.findByText("Sold (1)");
  screen.getByText(/Marked Listed. Check eBay./);
  expect(sent()).toMatchObject([
    {
      payment_method: "show_cash",
      total_cents: 1500,
      cards: [
        { card_id: 9, paid_cents: null },
        { card_id: 10, paid_cents: null },
      ],
    },
  ]);
});

it("sells low-value cards by count, and fixes the sale", async () => {
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  type("How many low-value cards", "500");
  press("Add");
  await screen.findByText("500 low-value cards");
  expect(screen.getByLabelText(TOTAL)).toHaveFocus();
  type(TOTAL, "10");
  press("Sold for $10.00");
  fireEvent.click(await screen.findByRole("button", { name: "Fix sale 500 low-value cards" }));
  await waitFor(() => expect(screen.getByLabelText(TOTAL)).toHaveValue("10.00"));
  screen.getByText(/cost \$25.00/);
  expect(sent()).toMatchObject([{ total_cents: 1000, cards: [{ card_id: null, count: 500, paid_cents: null }] }]);
});

it("keeps a sale that isn't saved, also after a refresh, and sends it again with the same id", async () => {
  const { unmount } = render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  type(TOTAL, "20");
  failOnce = true;
  press("Sold for $20.00");
  await screen.findByText("Not saved. Not now.");
  press("Done, wrap it up");
  expect(screen.getByText("1 sale isn't saved yet.")).toBeTruthy();
  expect(screen.queryByLabelText("Cash counted")).toBeNull();
  unmount();
  // Another device closes the show in the meantime.
  [open, closed] = [null, { ...show, closed: true }];
  const later = render(<ShowModeView v={{}} />);
  await screen.findByText(/1 sale on this device isn't saved/);
  later.unmount();
  [open, closed] = [show, null];
  render(<ShowModeView v={{}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByText("Sold (1)");
  expect(sent()).toHaveLength(2);
  expect(sent()[1]).toEqual(sent()[0]);
  await waitFor(() => expect(screen.queryByText(/Not saved/)).toBeNull());
});

it("fixes a sale: takes it back and opens it again, filled in", async () => {
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  await add("trout", "TEST Trout");
  type(TOTAL, "30");
  type("Price of CL-000010", "10");
  press("Venmo");
  press("Sold for $30.00");
  fireEvent.click(await screen.findByRole("button", { name: "Fix sale CL-000009" }));
  await waitFor(() => expect(screen.getByLabelText(TOTAL)).toHaveValue("30.00"));
  expect(calls.at(-1)?.path).toBe(`/api/card-shows/4/sales/${String(sent()[0].client_id)}`);
  expect(screen.getByLabelText("Price of CL-000010")).toHaveValue("10.00");
  expect(screen.getByRole("button", { name: "Venmo" })).toHaveAttribute("aria-pressed", "true");
  type(TOTAL, "25");
  press("Sold for $25.00");
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]).toMatchObject({ total_cents: 2500, payment_method: "venmo" });
  expect(sent()[1].client_id).not.toBe(sent()[0].client_id);
});

it("lets go of a sale that was saved although its answer got lost", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  type(TOTAL, "20");
  failOnce = true;
  press("Sold for $20.00");
  await screen.findByText("Not saved. Not now.");
  open = { ...show, sales: [savedSale(sent()[0])] };
  await vi.advanceTimersByTimeAsync(5000);
  await screen.findByText("Sold (1)");
  expect(screen.queryByText(/Not saved/)).toBeNull();
  vi.useRealTimers();
});

it("brings along a show that was open in this browser", async () => {
  open = null;
  const old = { name: "TEST show", date: "2026-12-22", startCashCents: 10000, sales: [], buys: [] };
  localStorage.setItem("cardlot_open_show", JSON.stringify(old));
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  expect(calls[0]).toMatchObject({ path: "/api/card-shows", body: { name: "TEST show", start_cash_cents: 10000 } });
  expect(localStorage.getItem("cardlot_open_show")).toBeNull();
});

it("keeps the costs hidden in the search results too", async () => {
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  type("Find a card", "judge");
  await screen.findByRole("option", { name: /cost \$10.00/ });
  await add("judge", "TEST Judge");
  press("Hide costs");
  type("Find a card", "trout");
  await screen.findByRole("option", { name: /TEST Trout/ });
  expect(screen.queryByText(/cost \$/)).toBeNull();
});

const PAY = "What we pay, for everything";

it("asks to finish a half typed sale and buy before the cash is counted", async () => {
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  press("Buy");
  type("Card bought 1", "TEST star");
  press("Done, wrap it up");
  expect(screen.getAllByRole("alert")).toHaveLength(2);
  press("Go to the buy");
  type("Card bought 1", "");
  press("Done, wrap it up");
  press("Go to the sale");
  press("Take out CL-000009");
  press("Done, wrap it up");
  expect(screen.getByLabelText("Cash counted")).toBeTruthy();
});

it("buys several cards from one person for one price, paid any way", async () => {
  render(<ShowModeView v={{ closeShowMode: vi.fn() }} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Buy");
  type("Vendor", "TEST Dealer");
  type("Card bought 1", "TEST star");
  fireEvent.keyDown(screen.getByLabelText("Card bought 1"), { key: "Enter" });
  expect(document.activeElement).toBe(screen.getByLabelText("Card bought 2"));
  type("Card bought 2", "TEST other");
  fireEvent.keyDown(screen.getByLabelText("Card bought 2"), { key: "Enter" });
  fireEvent.keyDown(screen.getByLabelText("Card bought 3"), { key: "Enter" }); // empty: on to the price
  expect(document.activeElement).toBe(screen.getByLabelText(PAY));
  type(PAY, "30");
  type("Price of card 1", "20");
  expect(screen.getByLabelText("Price of card 2").getAttribute("placeholder")).toBe("$10.00");
  press("Venmo");
  cleanup(); // a refresh in the middle
  render(<ShowModeView v={{ closeShowMode: vi.fn() }} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Buy");
  press("Buy for $30.00");
  await screen.findByText("TEST other");
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toMatchObject({
    vendor: "TEST Dealer",
    total_cents: 3000,
    cards: [
      { description: "TEST star", price_cents: 2000 },
      { description: "TEST other", price_cents: null },
    ],
    payment: { method: "venmo", partner: null, personal_choice: null },
    lot: "TEST Dealer Purchase 2",
  });
  // The vendor stays for the next cards from the same table.
  expect(screen.getByLabelText<HTMLInputElement>("Vendor").value).toBe("TEST Dealer");
  expect(screen.getByLabelText<HTMLInputElement>("Card bought 1").value).toBe("");
  expect(document.activeElement).toBe(screen.getByLabelText("Card bought 1"));

  press("Undo buy 2 cards from TEST Dealer");
  await screen.findByText("Bought and traded (0)");
  expect(calls[1].path).toMatch(/\/buys\/[0-9a-f]+$/);
});

it("asks which partner paid, and what for, before it books their own money", async () => {
  render(<ShowModeView v={{ closeShowMode: vi.fn() }} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Buy");
  type("Vendor", "TEST Dealer");
  type("Card bought 1", "TEST star");
  type(PAY, "30");
  press("Partner paid personally");
  expect(screen.getByRole("alert").textContent).toBe("Pick pay back, or add to capital.");
  type("Which partner paid", "jaren");
  type("Pay back, or add to capital?", "pay_back");
  press("Buy for $30.00");
  await screen.findByText("Bought and traded (1)");
  expect(calls[0].body).toMatchObject({
    payment: { method: "partner_personal", partner: "jaren", personal_choice: "pay_back" },
    lot: "",
  });
});

it("trades cards at the show, with the cash on top from the box", async () => {
  render(<ShowModeView v={{ closeShowMode: vi.fn(), role: "approver" }} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Trade");
  await screen.findByRole("heading", { name: "Trade at TEST show" });
  expect(screen.queryByLabelText("Date *")).toBeNull(); // the show's own
  type("Vendor *", "TEST Dealer");
  type("Our cards going out *", "judge");
  fireEvent.click(await screen.findByRole("option", { name: /TEST Judge/ }));
  type("CL-000009 credit", "25");
  type("New card 1 name", "TEST theirs");
  press("↗ We pay them");
  type("Cash we pay them, from the box", "5");
  expect(screen.getByText(/Sales tax inside: \$1.42/)).toBeTruthy();
  expect(screen.getByText("Credit 1280 Cash-on-Hand")).toBeTruthy();
  press("Save and post trade");
  await screen.findByText("Bought and traded (1)");
  expect(calls[0]).toMatchObject({
    path: "/api/card-shows/4/trades",
    body: {
      vendor: "TEST Dealer",
      cards_out: [{ card_id: 9, credit_cents: 2500 }],
      cards_in: [{ description: "TEST theirs", price_cents: 3000 }],
      cash_paid_cents: 500,
      cash_received_cents: 0,
      lot: "",
    },
  });
  expect(screen.queryByRole("heading", { name: "Trade at TEST show" })).toBeNull();
  expect(screen.getByText(/Traded for our TEST Judge \(CL-000009\)/)).toBeTruthy();
  expect(screen.getByText(/Marked Listed. Check eBay/)).toBeTruthy();
});

it("lets Jesse post everything of a closed show at once, and only Jesse", async () => {
  open = null;
  waiting = [{ show_id: 3, name: "TEST earlier show", show_date: "2026-12-20", entries: 4 }];
  const { unmount } = render(<ShowModeView v={{ role: "partner" }} />);
  await screen.findByText(/4 entries wait for Jesse to post/);
  expect(screen.queryByRole("button", { name: "Post all 4" })).toBeNull();
  unmount();
  render(<ShowModeView v={{ role: "approver" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Post all 4" }));
  await waitFor(() => expect(screen.queryByText(/TEST earlier show/)).toBeNull());
  expect(calls).toEqual([{ path: "/api/card-shows/3/post-all", body: {} }]);
});
