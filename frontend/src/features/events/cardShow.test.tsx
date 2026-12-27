import { MICHIGAN, MICHIGAN_ON_DAY } from "../../test/michiganTax";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyBuy } from "../inventory/showMode/buyLogic";
import { todayLocal } from "../performance/dateRange";
import { CardShowPage } from "./CardShowPage";
import { EventList } from "./EventList";
import { ShowsToWrapUp } from "./ShowsToWrapUp";

const show = {
  id: 4,
  client_id: "opened-elsewhere",
  closed: false,
  state: "open",
  place: "",
  name: "TEST show",
  show_date: "2026-12-22",
  counted_cash_cents: null as number | null,
  start_cash_cents: 10000,
  has_cash_box: true,
  lot: "TEST show",
  expected_cash_cents: 10000,
  sales: [] as unknown[],
  buys: [] as unknown[],
  drafts: [] as object[],
  tax_state: "",
  tax_place: "",
  tax: MICHIGAN,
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
    at: "2026-12-22T15:00:00Z",
    changes: [],
    pile_count: body.pile_count ?? 0,
    partner: "",
    personal_choice: "",
    received_cents: 0,
    vendor: body.vendor,
    description: cards.length === 1 ? cards[0].description : `${cards.length} cards`,
    price_cents: body.total_cents,
    payment_method: payment.method,
    cards: cards.map(({ description }) => ({
      card_id: description.length,
      description,
      price_cents: Number(body.total_cents) / cards.length,
    })),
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
  const { client_id, payment_method, total_cents, buyer = "" } = body;
  const at = "2026-12-22T15:05:00Z";
  return { client_id, at, changes: [] as object[], buyer, payment_method, total_cents, tax_cents: 0, lines };
}
/** The one show there is, as the server has it. */
let open = show;
const results = {
  name: "TEST show",
  show_date: "2026-12-22",
  place: "",
  previous_show_id: null,
  table_fee: null,
  people: 3,
  sales: { count: 2, cards: 50, from_inventory: 2, from_pile: 48, total_cents: 7420, tax_cents: 420, net_cents: 7000 },
  buys: { count: 1, cards: 2, total_cents: 3000, paid: [{ payment_method: "zelle", count: 1, cents: 3000 }] },
  trades: { count: 0 },
  profit_cents: -250,
  refunds: null,
  cards_without_cost: 40,
  best_sale: { description: "TEST Trout", serial: "CL-000010", price_cents: 5000, profit_cents: 4000 },
  best_pickup: null,
  best_hour: { starts_at: "2026-12-22T15:00:00Z", sales: 2, total_cents: 7420 },
  cash: { start_cents: 10000, expected_cents: 10000, counted_cents: 9850, difference_cents: -150 },
  waiting_entries: 0,
  money_to_arrive: [{ payment_method: "venmo", count: 1, cents: 5300 }],
  can_open_again: true,
};
/** Shows that still have to be wrapped up. */
let toWrapUp: object[] = [];
/** Someone gave the final OK. */
let booked = false;
/** What the server answers when the OK can't be given. */
let refusal = "";
let events: object[] = [];
let failOnce = false;
let offline = false;
/** What was saved half typed. */
let drafts: Record<string, unknown>[] = [];
/** Nothing is open on the server. */
let noneOpen = false;
let calls: { path: string; body: Record<string, unknown> }[] = [];

/** What the show puts in the books. */
function booking() {
  const sales = open.sales as { client_id: string; total_cents: number }[];
  const entries = sales.map(({ client_id, total_cents }) => ({
    client_id,
    what: `Sold TEST for ${total_cents} cents`,
    parts: [{ label: "Cash box", cents: total_cents }],
  }));
  const count = { client_id: "", what: "The cash count", parts: [{ label: "Cash box", cents: -120 }] };
  const totals = [{ label: "Cards in stock, at cost", cents: -1000 }];
  return { entries: [...entries, count], totals, booked, version: `v${sales.map((each) => each.client_id)}` };
}

let piles: object[] = [];
afterEach(() => (piles = []));

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path.includes("/by-serial/")) return new Response(JSON.stringify(path.endsWith("CL-000009") ? judge : trout));
  if (path.startsWith("/api/names/")) return new Response("[]");
  if (path === "/api/inventory/cards/filter-choices")
    return new Response(JSON.stringify({ lots: ["TEST Dealer Purchase 1"] }));
  if (path.startsWith("/api/business/sales-tax/on/")) return new Response(JSON.stringify(MICHIGAN_ON_DAY));
  if (path === "/api/inventory/low-value")
    return new Response(JSON.stringify({ cards: 1000, cost_cents: 5000, piles }));
  if (path.startsWith("/api/inventory/cards")) {
    const found = [judge, trout].filter((card) => card.description.toLowerCase().includes(searched(path)));
    return new Response(JSON.stringify(found));
  }
  if (offline) throw new TypeError("Failed to fetch");
  if (path.includes("/drafts/")) {
    const id = /drafts\/(\w+)/.exec(path)?.[1];
    drafts = drafts.filter((each) => each.client_id !== id);
    if (init?.body) drafts.push({ client_id: id, ...JSON.parse(String(init.body)) });
    return new Response("null");
  }
  if (path.endsWith("/results")) {
    const paid = [{ payment_method: "show_cash", count: 1, cents: 2120 }];
    const waiting_entries = booked ? 0 : 2;
    return new Response(JSON.stringify({ ...results, sales: { ...results.sales, paid }, waiting_entries }));
  }
  if (path === "/api/events") return new Response(JSON.stringify(events));
  if (init?.method === "DELETE") {
    calls.push({ path, body: {} });
    open = { ...show, sales: [] };
  }
  if (path.endsWith("/to-wrap-up")) return new Response(JSON.stringify(toWrapUp));
  if (path.endsWith("/booking")) return new Response(JSON.stringify(booking()));
  if (path.endsWith("/book")) {
    calls.push({ path, body: JSON.parse(String(init?.body)) });
    if (refusal) return new Response(JSON.stringify({ detail: refusal }), { status: 400 });
    booked = true;
    return new Response(JSON.stringify(booking()));
  }
  if (noneOpen && path.endsWith("/open")) return new Response("null");
  if (!init?.body) return new Response(JSON.stringify(open));
  const body = JSON.parse(String(init.body));
  calls.push({ path, body });
  if (failOnce) {
    failOnce = false;
    return new Response(JSON.stringify({ detail: "Not now." }), { status: 500 });
  }
  const replaced = path.match(/\/(sales|buys|trades)\/(\w+)$/);
  if (replaced) {
    // The correct one in the place of the old one, on a show in any state.
    const changes = [{ at: "2026-12-22T16:00:00Z", by: "TEST Jesse", was: "Sold TEST for $30.00, cash" }];
    if (replaced[1] === "sales") open = { ...open, sales: [{ ...savedSale(body), changes }] };
    else
      open = {
        ...open,
        buys: [
          { ...savedBuy({ payment: { method: "show_cash" }, ...body, cards: body.cards ?? body.cards_in }), changes },
        ],
      };
  } else if (path.endsWith("/start")) {
    const cash = body.start_cash_cents;
    open = { ...show, start_cash_cents: Number(cash), has_cash_box: cash !== null };
  } else if (path.endsWith("/sales")) {
    open = { ...open, sales: [...open.sales, savedSale(body)] };
  } else if (path.endsWith("/buys")) {
    open = { ...open, buys: [...open.buys, savedBuy(body)] };
  } else if (path.endsWith("/trades")) {
    const buy = savedBuy({
      ...body,
      cards: body.cards_in,
      total_cents: body.cash_paid_cents,
      payment: { method: "show_cash" },
    });
    const { serial, description } = judge;
    const cards_out = [{ card_id: 9, serial, description, was_listed: true, credit_cents: 2500 }];
    const received_cents = body.cash_received_cents;
    open = { ...show, buys: [{ ...buy, received_cents, cards_out }] };
  } else if (path.endsWith("/close")) {
    open = { ...open, state: "done", closed: true, counted_cash_cents: Number(body.counted_cash_cents) };
  } else if (path.endsWith("/open-again")) {
    open = { ...open, state: "open", closed: false, counted_cash_cents: null };
  } else if (path.startsWith("/api/card-shows")) open = { ...show, client_id: String(body.client_id) };
  return new Response(JSON.stringify(open));
}

beforeEach(() => {
  open = show;
  toWrapUp = [];
  booked = false;
  refusal = "";
  events = [];
  calls = [];
  failOnce = false;
  offline = false;
  drafts = [];
  noneOpen = false;
  vi.stubGlobal("fetch", vi.fn(fakeServer));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  vi.unstubAllGlobals();
});
/** The browser's storage is full: nothing new fits, and nothing was kept before. */
const fillStorage = () =>
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
/** Whether the browser would ask before it closes or reloads the page. */
const asksBeforeLeaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("finishes the show, shows what it made, and opens it again", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Finish event");
  type("Cash counted", "98.50");
  expect(screen.getByRole("status").textContent).toMatch(/^\$1.50 short/);
  fireEvent.click(screen.getAllByRole("button", { name: "Finish event" })[1]);
  await screen.findByText(/loss on what we sold, after tax, without 40 cards/);
  expect(calls).toEqual([{ path: "/api/card-shows/4/close", body: { counted_cash_cents: 9850 } }]);
  expect(screen.getByRole("group", { name: "Cash box" })).toHaveTextContent("Over or short$1.50 short");
  expect(screen.getByRole("group", { name: "Sales (2)" })).toHaveTextContent("Cash (1)$21.20");
  expect(screen.getByRole("group", { name: "Still to arrive in the bank" })).toHaveTextContent("Venmo (1)$53.00");
  expect(screen.queryByRole("group", { name: /Trades/ })).toBeNull();
  press("Open again");
  await screen.findByRole("button", { name: "Sell" });
  expect(calls[1].path).toBe("/api/card-shows/4/open-again");
});

it("shows the totals of the show, by way of paying", async () => {
  const sale = { ...savedSale({ payment_method: "show_cash", total_cents: 1060, cards: [] }), tax_cents: 60 };
  const sales = [sale, sale, { ...sale, payment_method: "venmo", total_cents: 530, tax_cents: 30 }].map(
    (one, index) => ({
      ...one,
      client_id: `s${index}`,
    }),
  );
  const buy = savedBuy({
    client_id: "b1",
    vendor: "TEST V",
    cards: [{ description: "TEST A" }],
    total_cents: 2000,
    payment: {},
  });
  const trade = { ...buy, client_id: "b2", price_cents: 500, cards_out: [judge, trout], payment_method: "show_cash" };
  open = { ...show, sales, buys: [{ ...buy, payment_method: "zelle" }, trade] };
  render(<CardShowPage v={{}} showId={4} />);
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
    "Should be in the box$100.00",
  ]);
});

/** Types in the search box and presses Enter once the card is offered. */
async function add(text: string, description: string) {
  type("Find a card", text);
  await screen.findByRole("option", { name: new RegExp(description) });
  fireEvent.keyDown(screen.getByLabelText("Find a card"), { key: "Enter" });
}
const PAY = "What we pay, for everything";
const TOTAL = "What the buyer pays, for everything";
const PILE_CARDS = { card_id: null, count: 50, paid_cents: null };
const ONE_CARD = { total_cents: 500, cards: [{ description: "TEST star" }], payment: { method: "show_cash" }, lot: "" };
const sent = () => calls.filter((call) => call.path.endsWith("/sales")).map((call) => call.body);

it("sells several cards for one price from the keyboard, and is ready for the next buyer at once", async () => {
  render(<CardShowPage v={{}} showId={4} />);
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
  await screen.findByText(/^Everything so far \(1\)/);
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

it("sells low-value cards by count", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  type("How many low-value cards", "500");
  press("Add");
  await screen.findByText("500 low-value cards");
  expect(screen.getByLabelText(TOTAL)).toHaveFocus();
  type(TOTAL, "10");
  press("Sold for $10.00");
  await screen.findByRole("button", { name: "Change Sold: 500 low-value cards" });
  expect(sent()).toMatchObject([{ total_cents: 1000, cards: [{ card_id: null, count: 500, paid_cents: null }] }]);
});

it("asks which pile the cards come from, once a pile has a name", async () => {
  piles = [{ id: 3, name: "TEST dollar box", cards: 40, cost_cents: 800 }];
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("option", { name: "TEST dollar box (40 left)" });
  fireEvent.change(screen.getByLabelText("Which pile"), { target: { value: "3" } });
  type("How many low-value cards", "5");
  press("Add");
  await screen.findByText("5 x TEST dollar box");
  type(TOTAL, "5");
  press("Sold for $5.00");
  await screen.findByRole("button", { name: /^Change Sold: 5 / });
  expect(sent()).toMatchObject([{ total_cents: 500, cards: [{ card_id: null, pile_id: 3, count: 5 }] }]);
});

it("keeps a sale that isn't saved, also after a refresh, and sends it again with the same id", async () => {
  const { unmount } = render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  type(TOTAL, "20");
  failOnce = true;
  press("Sold for $20.00");
  await screen.findByText("Not saved. Not now.");
  press("Finish event");
  expect(screen.getByText("1 entry isn't saved yet.")).toBeTruthy();
  expect(screen.queryByLabelText("Cash counted")).toBeNull();
  unmount();
  // Another device closes the show in the meantime.
  open = { ...show, state: "done", closed: true };
  const later = render(<CardShowPage v={{}} showId={4} />);
  await screen.findByText(/1 entry on this device isn't saved/);
  expect(screen.getByText("TEST Judge: $20.00, Cash")).toBeTruthy();
  later.unmount();
  open = show;
  render(<CardShowPage v={{}} showId={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByText(/^Everything so far \(1\)/);
  expect(sent()).toHaveLength(2);
  expect(sent()[1]).toEqual(sent()[0]);
  await waitFor(() => expect(screen.queryByText(/Not saved/)).toBeNull());
});

it("keeps selling without a connection, and sends everything by itself when it is back", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  type(TOTAL, "20");
  offline = true;
  press("Sold for $20.00");
  await screen.findByText(/No connection. 1 entry waiting to be sent/);
  await add("trout", "TEST Trout"); // from the list kept in this page; never sold, so it isn't sent
  press("Take out CL-000010");
  press("Buy");
  type("Card bought 1", "TEST star");
  type(PAY, "5");
  press("Buy for $5.00");
  await screen.findByText(/No connection. 2 entries waiting to be sent/);
  press("Finish event");
  expect(screen.queryByLabelText("Cash counted")).toBeNull();
  await vi.advanceTimersByTimeAsync(5000);
  expect(calls).toHaveLength(0);
  offline = false;
  await vi.advanceTimersByTimeAsync(5000);
  await screen.findByText(/^Everything so far \(2\)/);
  expect(screen.queryByText(/No connection/)).toBeNull();
  expect(calls.map((call) => call.path)).toEqual(["/api/card-shows/4/sales", "/api/card-shows/4/buys"]);
  vi.useRealTimers();
});

it("never says an entry is kept when the device couldn't keep it, and asks before the page closes", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const storage = fillStorage();
  const page = render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  expect(asksBeforeLeaving()).toBe(false);
  await add("judge", "TEST Judge");
  type(TOTAL, "20");
  expect(asksBeforeLeaving()).toBe(true);
  offline = true;
  press("Sold for $20.00");
  await screen.findByText(/No connection, and this browser can't keep entries .* 1 entry is only on this screen/);
  expect(screen.getByText("Only on this screen")).toBeTruthy();
  expect(screen.queryByText(/kept on this device/i)).toBeNull();
  expect(asksBeforeLeaving()).toBe(true);

  // Another page of CARDLOT and back: it is still there.
  page.unmount();
  offline = false;
  const again = render(<CardShowPage v={{}} showId={4} />);
  await screen.findByText(/^Everything so far \(1\)/);
  expect(sent()).toHaveLength(1);
  // A moment later: the page first shows the server's answer, then lets go of its own copy.
  await waitFor(() => expect(asksBeforeLeaving()).toBe(false));

  // There is room again: it is kept by itself, and the usual words are back.
  offline = true;
  type(TOTAL, "7");
  await vi.advanceTimersByTimeAsync(5000);
  await screen.findByText(/No connection, and this browser can't keep/);
  storage.mockRestore();
  press("Try to keep it here");
  await screen.findByText(/it is kept on this device/);
  expect(asksBeforeLeaving()).toBe(false);
  again.unmount();
  vi.useRealTimers();
});

it("keeps an offline entry through a reload, and sends it once", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const page = render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  type(TOTAL, "20");
  offline = true;
  press("Sold for $20.00");
  await screen.findByText("Kept on this device");
  expect(asksBeforeLeaving()).toBe(false);
  page.unmount();
  offline = false;
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByText(/^Everything so far \(1\)/);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sent()).toHaveLength(1);
  vi.useRealTimers();
});

it("saves what is half typed, and deletes it when the boxes are cleared", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  type(TOTAL, "20");
  await waitFor(() => expect(drafts).toMatchObject([{ kind: "sale", content: { total: "20" } }]), { timeout: 3000 });
  press("Clear this sale");
  expect(screen.getByLabelText(TOTAL)).toHaveValue("");
  await waitFor(() => expect(drafts).toEqual([]), { timeout: 3000 });
  expect(calls).toEqual([]);
});

it("goes on with a buy that was started on another device, and lets go of one taken there", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const content = { ...emptyBuy("TEST V"), cards: [{ title: "TEST star", price: "" }], total: "7" };
  const theirs = { client_id: "b7", kind: "buy", content, by: "TEST Lucas", device_id: "other", device: "tablet" };
  open = { ...show, drafts: [theirs] };
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByText("Unfinished buy, TEST Lucas on another tablet");
  press("Go on with it here");
  await waitFor(() => expect(screen.getByLabelText(PAY)).toHaveValue("7"));
  expect(drafts).toMatchObject([{ client_id: "b7", take_over: true }]);
  await vi.advanceTimersByTimeAsync(1000); // saved from here now
  open = { ...show, drafts: [{ ...theirs, device_id: "a third one" }] };
  await vi.advanceTimersByTimeAsync(5000);
  await waitFor(() => expect(screen.getByLabelText(PAY)).toHaveValue(""));
  vi.useRealTimers();
});

it("keeps a half-typed trade when its screen is closed", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Trade");
  type("New card 1 name", "TEST theirs");
  press("Close");
  press("Trade");
  expect(screen.getByLabelText("New card 1 name")).toHaveValue("TEST theirs");
  press("Clear this trade");
  press("Trade");
  expect(screen.getByLabelText("New card 1 name")).toHaveValue("");
});

it("changes a sale: the old one stays until the correct one is saved in its place", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  await add("trout", "TEST Trout");
  type(TOTAL, "30");
  type("Price of CL-000010", "10");
  type("Buyer", "TEST Pat");
  press("Venmo");
  press("Sold for $30.00");
  fireEvent.click(await screen.findByRole("button", { name: "Change Sold: TEST Judge, TEST Trout" }));
  const boxes = within(await screen.findByRole("dialog", { name: "Change the sale" }));
  await waitFor(() => expect(boxes.getByLabelText(TOTAL)).toHaveValue("30.00"));
  expect(calls).toHaveLength(1); // nothing is taken back yet
  expect(boxes.getByLabelText("Price of CL-000010")).toHaveValue("10.00");
  expect(boxes.getByLabelText("Buyer")).toHaveValue("TEST Pat");
  expect(boxes.getByRole("button", { name: "Venmo" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.change(boxes.getByLabelText(TOTAL), { target: { value: "25" } });
  fireEvent.click(boxes.getByRole("button", { name: "Save the change" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls[1].path).toBe(`/api/card-shows/4/sales/${String(calls[0].body.client_id)}`);
  expect(calls[1].body).toMatchObject({ total_cents: 2500, payment_method: "venmo", buyer: "TEST Pat" });
  expect(calls[1].body.client_id).not.toBe(calls[0].body.client_id);
  expect(screen.getByText(/TEST Jesse. It was: Sold TEST for \$30.00, cash/)).toBeTruthy();
});

it("changes a finished show, and says what that does to the cash count", async () => {
  const sale = savedSale({ client_id: "s1", payment_method: "show_cash", total_cents: 5000, cards: [PILE_CARDS] });
  open = { ...show, sales: [sale], state: "done", closed: true, counted_cash_cents: 9850 };
  render(<CardShowPage v={{}} showId={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "Change Sold: 50 low-value cards" }));
  await waitFor(() => expect(screen.getByLabelText(TOTAL)).toHaveValue("50.00"));
  type(TOTAL, "5");
  expect(screen.getByText("The cash count was $1.50 short. With this change it is $43.50 over.")).toBeTruthy();
  press("Save the change");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls).toMatchObject([{ path: "/api/card-shows/4/sales/s1", body: { total_cents: 500 } }]);
});

it("keeps what was typed when a change is refused", async () => {
  open = { ...show, buys: [savedBuy({ client_id: "b1", vendor: "TEST V", ...ONE_CARD })] };
  render(<CardShowPage v={{}} showId={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "Change Bought: TEST star" }));
  type(PAY, "7");
  failOnce = true;
  press("Save the change");
  await screen.findByText("Not now.");
  expect(screen.getByLabelText(PAY)).toHaveValue("7");
  press("Save the change");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls[1]).toMatchObject({ path: "/api/card-shows/4/buys/b1", body: { vendor: "TEST V", total_cents: 700 } });
});

it("finds a line by type, person or card", async () => {
  const sale = savedSale({
    client_id: "s1",
    payment_method: "venmo",
    total_cents: 500,
    buyer: "Pat",
    cards: [PILE_CARDS],
  });
  open = { ...show, sales: [sale], buys: [savedBuy({ client_id: "b1", vendor: "TEST V", ...ONE_CARD })] };
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByText(/^Everything so far \(2\)/);
  const lines = () =>
    screen.queryAllByRole("button", { name: /^Change / }).map((line) => line.getAttribute("aria-label"));
  expect(lines()).toEqual(["Change Sold: 50 low-value cards", "Change Bought: TEST star"]); // newest first
  type("Type", "bought");
  expect(lines()).toEqual(["Change Bought: TEST star"]);
  type("Type", "");
  type("Search the list", "pat low");
  expect(lines()).toEqual(["Change Sold: 50 low-value cards"]);
});

it("lets go of a sale that was saved although its answer got lost", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  type(TOTAL, "20");
  failOnce = true;
  press("Sold for $20.00");
  await screen.findByText("Not saved. Not now.");
  open = { ...show, sales: [savedSale(sent()[0])] };
  await vi.advanceTimersByTimeAsync(5000);
  await screen.findByText(/^Everything so far \(1\)/);
  expect(screen.queryByText(/Not saved/)).toBeNull();
  // Let go for good: undone later, it stays undone.
  press("Undo Sold: TEST Judge");
  await screen.findByText(/^Everything so far \(0\)/);
  await vi.advanceTimersByTimeAsync(5000);
  expect(screen.queryByText(/Not saved/)).toBeNull();
  expect(sent()).toHaveLength(1);
  vi.useRealTimers();
});

it("brings along a show that was open in this browser", async () => {
  noneOpen = true;
  const old = { name: "TEST show", date: "2026-12-22", startCashCents: 10000, sales: [], buys: [] };
  localStorage.setItem("cardlot_open_show", JSON.stringify(old));
  render(<EventList v={{}} onlyShows={false} />);
  await screen.findByText(/No events yet/);
  expect(calls[0]).toMatchObject({ path: "/api/card-shows", body: { name: "TEST show", start_cash_cents: 10000 } });
  expect(localStorage.getItem("cardlot_open_show")).toBeNull();
});

it("keeps the costs hidden in the search results too", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  type("Find a card", "judge");
  await screen.findByRole("option", { name: /cost \$10.00/ });
  await add("judge", "TEST Judge");
  press("Hide costs");
  type("Find a card", "trout");
  await screen.findByRole("option", { name: /TEST Trout/ });
  expect(screen.queryByText(/cost \$/)).toBeNull();
});

it("asks to finish a half typed sale and buy before the cash is counted", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  await add("judge", "TEST Judge");
  press("Buy");
  type("Card bought 1", "TEST star");
  press("Finish event");
  expect(screen.getAllByRole("alert")).toHaveLength(2);
  press("Go to the buy");
  type("Card bought 1", "");
  press("Finish event");
  press("Go to the sale");
  press("Take out CL-000009");
  press("Finish event");
  expect(screen.getByLabelText("Cash counted")).toBeTruthy();
});

it("buys several cards from one person for one price, paid any way", async () => {
  render(<CardShowPage v={{}} showId={4} />);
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
  render(<CardShowPage v={{}} showId={4} />);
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
    lot: "TEST show",
  });
  // The vendor stays for the next cards from the same table.
  expect(screen.getByLabelText<HTMLInputElement>("Vendor").value).toBe("TEST Dealer");
  expect(screen.getByLabelText<HTMLInputElement>("Card bought 1").value).toBe("");
  expect(document.activeElement).toBe(screen.getByLabelText("Card bought 1"));

  press("Undo Bought: TEST star, TEST other");
  await screen.findByText(/^Everything so far \(0\)/);
  expect(calls[1].path).toMatch(/\/buys\/[0-9a-f]+$/);
});

it("asks which partner paid, and what for, before it books their own money", async () => {
  render(<CardShowPage v={{}} showId={4} />);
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
  await screen.findByText(/^Everything so far \(1\)/);
  expect(calls[0].body).toMatchObject({
    payment: { method: "partner_personal", partner: "jaren", personal_choice: "pay_back" },
    lot: "TEST show",
  });
});

it("trades cards at the show, with the cash on top from the box", async () => {
  render(<CardShowPage v={{ role: "approver", canPost: true }} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Trade");
  await screen.findByRole("heading", { name: "Trade at TEST show" });
  expect(screen.queryByLabelText("Date *")).toBeNull(); // the show's own
  type("Vendor, if you know the name", "TEST Dealer");
  type("Our cards going out *", "judge");
  fireEvent.click(await screen.findByRole("option", { name: /TEST Judge/ }));
  type("CL-000009 credit", "25");
  type("New card 1 name", "TEST theirs");
  press("↗ We pay them");
  type("Cash we pay them, from the box", "5");
  expect(screen.getByText(/Sales tax inside: \$1.42/)).toBeTruthy();
  expect(screen.getByText("Credit 1280 Cash-on-Hand")).toBeTruthy();
  press("Save and post trade");
  await screen.findByText(/^Everything so far \(1\)/);
  expect(calls[0]).toMatchObject({
    path: "/api/card-shows/4/trades",
    body: {
      vendor: "TEST Dealer",
      cards_out: [{ card_id: 9, credit_cents: 2500 }],
      cards_in: [{ description: "TEST theirs", price_cents: 3000 }],
      cash_paid_cents: 500,
      cash_received_cents: 0,
      lot: "TEST show",
    },
  });
  expect(screen.queryByRole("heading", { name: "Trade at TEST show" })).toBeNull();
  expect(screen.getByText("For our TEST Judge")).toBeTruthy();
  expect(screen.getByText(/Marked Listed. Check eBay/)).toBeTruthy();
});

it("changes a trade from cash on top to an even swap", async () => {
  const trade = savedBuy({ client_id: "t1", vendor: "TEST V", ...ONE_CARD, total_cents: 500 });
  const { serial, description } = judge;
  const cards_out = [{ card_id: 9, serial, description, was_listed: false, credit_cents: 2500 }];
  open = { ...show, buys: [{ ...trade, cards: [{ ...trade.cards[0], price_cents: 3000 }], cards_out }] };
  render(<CardShowPage v={{ role: "approver", canPost: true }} showId={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "Change Trade, we paid them: TEST star" }));
  await screen.findByRole("heading", { name: "Change the trade" });
  expect(screen.getByLabelText("CL-000009 credit")).toHaveValue("25.00");
  expect(screen.getByLabelText("Cash we pay them, from the box")).toHaveValue("5.00");
  press("No cash");
  type("New card 1 value", "25");
  press("Save the change");
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Change the trade" })).toBeNull());
  expect(calls).toMatchObject([
    { path: "/api/card-shows/4/trades/t1", body: { vendor: "TEST V", cash_paid_cents: 0, cash_received_cents: 0 } },
  ]);
});

it("buys small cards for the pile by count, without a name", async () => {
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Buy");
  type("Or small cards for the low-value pile, by count", "300");
  type(PAY, "20");
  type("Card bought 1", "TEST star");
  expect(screen.getByRole("alert").textContent).toMatch(/as two buys/);
  type("Card bought 1", "");
  press("Buy for $20.00");
  await screen.findByText(/^Everything so far \(1\)/);
  expect(calls[0].body).toMatchObject({ vendor: "", total_cents: 2000, cards: [], pile_count: 300, lot: "TEST show" });
});

it("starts a planned show with the cash in the box", async () => {
  open = { ...show, state: "planned" };
  render(<CardShowPage v={{}} showId={4} />);
  await screen.findByLabelText("Cash in the box now *");
  type("Cash in the box now *", "200");
  press("Start the show");
  await screen.findByRole("button", { name: "Sell" });
  expect(calls).toEqual([{ path: "/api/card-shows/4/start", body: { start_cash_cents: 20000 } }]);
});

it("lists the events, makes a new one, and opens it", async () => {
  const event = { type: "card_show", id: 4, name: "TEST Novi", date: "2026-12-22", place: "TEST hall", state: "open" };
  const none = { sales: 0, sold_cents: 0, bought: 0 };
  events = [
    { ...event, sales: 2, sold_cents: 7420, bought: 1 },
    { ...event, ...none, id: 5, name: "TEST later", state: "planned" },
    { ...event, ...none, id: 5, type: "whatnot", name: "TEST stream", state: "planned" },
  ];
  const openEvents = vi.fn();
  const { unmount } = render(<EventList v={{ openEvents }} onlyShows />);
  expect(await screen.findByRole("region", { name: "On now" })).toHaveTextContent(
    "2 sales, $74.20 · 1 bought or traded",
  );
  expect(screen.queryByText("TEST stream")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /TEST Novi/ }));
  expect(openEvents).toHaveBeenLastCalledWith("shows", 4);
  unmount();
  render(<EventList v={{ openEvents }} onlyShows={false} />);
  fireEvent.click(await screen.findByRole("button", { name: /TEST stream/ }));
  expect(openEvents).toHaveBeenLastCalledWith("whatnot");
  press("New event");
  type("Name of the show *", "TEST new");
  type("Place", "TEST town");
  press("Create the card show");
  await waitFor(() => expect(openEvents).toHaveBeenLastCalledWith("shows", 4));
  expect(calls[0]).toMatchObject({ path: "/api/card-shows/plan", body: { name: "TEST new", place: "TEST town" } });
});

const finished = () => {
  const kept = savedSale({
    client_id: "sale1",
    payment_method: "show_cash",
    total_cents: 3000,
    cards: [{ card_id: 9, count: 1, paid_cents: null }],
  });
  open = { ...show, state: "done", closed: true, counted_cash_cents: 12880, sales: [kept] };
};

it("goes from the stats to the bookkeeping, where any owner corrects a line and says OK", async () => {
  finished();
  render(<CardShowPage v={{ role: "partner" }} showId={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "Next: bookkeeping" }));
  await screen.findByText(/Nothing is in the books yet/);
  expect(screen.getByRole("group", { name: "In all" })).toHaveTextContent("Cards in stock, at cost−$10.00");
  expect(screen.getByText("The cash count").closest("button")).toBeNull(); // counted, so not changed here

  fireEvent.click(screen.getByRole("button", { name: /Sold TEST for 3000 cents/ }));
  const boxes = within(await screen.findByRole("dialog", { name: "Change the sale" }));
  const total = await boxes.findByLabelText("What the buyer pays, for everything");
  fireEvent.change(total, { target: { value: "20" } });
  fireEvent.click(boxes.getByRole("button", { name: "Save the change" }));
  await screen.findByRole("button", { name: /Sold TEST for 2000 cents/ });

  const ok = screen.getByRole("button", { name: /OK, that's correct/ });
  await waitFor(() => expect(ok).toBeEnabled());
  fireEvent.click(ok);
  await screen.findByText(/All of this is in the books/);
  fireEvent.click(screen.getByRole("button", { name: /Play the recap/ }));
  const recap = within(await screen.findByRole("dialog", { name: "Recap of TEST show" }));
  expect(recap.getByRole("heading")).toHaveTextContent("TEST show is a wrap!");
  fireEvent.click(recap.getByRole("button", { name: "Close the recap" }));
  const [changed, said] = calls;
  expect(said).toEqual({ path: "/api/card-shows/4/book", body: { version: `v${changed.body.client_id}` } });
  expect(screen.queryByRole("button", { name: /OK, that's correct/ })).toBeNull();
  press("← Back to the stats");
  await screen.findByText("This event is in the books.");
});

it("says why the OK was refused, and that nothing is booked", async () => {
  finished();
  refusal = "2026-12 is locked.";
  render(<CardShowPage v={{}} showId={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "Next: bookkeeping" }));
  fireEvent.click(await screen.findByRole("button", { name: /OK, that's correct/ }));
  await screen.findByText("2026-12 is locked.");
  expect(screen.getByText(/Nothing is in the books yet/)).toBeTruthy();
});

it("reminds of a show that isn't in the books, but not of the one that is on today", async () => {
  toWrapUp = [
    { show_id: 3, name: "TEST earlier", show_date: "2026-12-20", finished: true },
    { show_id: 4, name: "TEST forgotten", show_date: "2026-12-19", finished: false },
    { show_id: 5, name: "TEST today", show_date: todayLocal(), finished: false },
  ];
  const openEvents = vi.fn();
  render(<ShowsToWrapUp v={{ openEvents }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Check the bookkeeping" }));
  expect(openEvents).toHaveBeenLastCalledWith("shows", 3);
  press("Finish it");
  expect(openEvents).toHaveBeenLastCalledWith("shows", 4);
  expect(screen.queryByText("TEST today")).toBeNull();
});

it("starts a shopping trip that buys, and finishes without counting any cash", async () => {
  open = { ...show, state: "planned", has_cash_box: false };
  render(<CardShowPage v={{}} showId={4} />);
  fireEvent.click(await screen.findByRole("button", { name: "Just shopping, no cash box" }));
  await screen.findByLabelText("Card bought 1"); // it opens ready to buy
  expect(calls).toEqual([{ path: "/api/card-shows/4/start", body: { start_cash_cents: null } }]);
  expect(screen.queryByText("Should be in the box")).toBeNull();
  press("Finish event");
  expect(screen.queryByLabelText("Cash counted")).toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name: "Finish event" }).at(-1) as HTMLElement);
  await waitFor(() =>
    expect(calls.at(-1)).toEqual({ path: "/api/card-shows/4/close", body: { counted_cash_cents: null } }),
  );
});
