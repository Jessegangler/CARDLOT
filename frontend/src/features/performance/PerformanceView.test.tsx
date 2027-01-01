import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { ViewModel } from "../../app/types";
import { GO_EVENT } from "../../lib/goTo";
import { PerformanceView } from "./PerformanceView";
import { addDays, todayLocal } from "./dateRange";
import { periodBefore, periodOf } from "./periods";

/** The view with the app's part: which of its pages is open. */
function Performance({ v }: { v: ViewModel }) {
  const [perfPage, openPerfPage] = useState(v.recapToOpen ? "goals" : "overview");
  return <PerformanceView v={{ ...v, perfPage, openPerfPage }} />;
}

const today = todayLocal();
const sale = (card_id: number, days_ago: number, lot: string) => ({
  card_id,
  serial: `CL-00000${card_id}`,
  description: `TEST card ${card_id}`,
  sport: "",
  lot,
  channel: "ebay",
  sold_date: addDays(today, -days_ago),
  price_cents: 1000,
  net_cents: 800,
  fees_known: true,
  from_sheet: true,
  cost_cents: 300,
  profit_cents: 500,
  days_to_sell: 10,
});
const SALES = [sale(3, 100, "TEST A"), sale(2, 40, "TEST B"), sale(1, 0, "TEST A")];
const SUMMARY = {
  listed_without_price: 0,
  attention: { listed_too_long: 2, hold_unassigned: 0, at_grader: 0, whatnot_awaiting_payout: 0 },
  lot_returns: [],
};

const EXPENSES = [
  { month: "2026-12", account_id: 1, code: "6041", name: "TEST selling fees", amount_cents: 400 },
  { month: "2026-12", account_id: 2, code: "6110", name: "TEST dues", amount_cents: 300 },
];
const row = (kind: string, label: string, account_id: number | null = null, code = "", cents = 0) => ({
  ...{ kind, label, account_id, code, level: 0, account_type: "" },
  amounts: account_id ? THIS_YEAR.map((_, back) => (back ? 0 : cents)) : [],
});
/** This year's months up to today, the last one first. Everything is booked in the last one. */
const THIS_YEAR = Array.from({ length: Number(today.slice(5, 7)) }, (_, index) => index + 1).reverse();
const profitAndLoss = (from: string) => ({
  columns: THIS_YEAR.map((month) => ({ date_from: `${from.slice(0, 5)}${String(month).padStart(2, "0")}-01` })),
  rows: [
    row("heading", "Income"),
    row("account", "TEST sales", 3, "4000", 2000),
    row("heading", "Cost of Goods Sold"),
    row("account", "TEST cards", 4, "5000", 600),
    row("heading", "Operating Expenses"),
    row("account", "TEST selling fees", 1, "6041", 400),
    row("account", "TEST dues", 2, "6110", 300),
  ],
});
const BESIDE = Array.from({ length: 12 }, () => ({
  ...{ month: "", new_cards_cents: 0, sales_tax_cents: 0, draws_cents: 0, booked: 1 },
  drafts: 2,
}));
const CHECK = { cards: 5, recorded_sales: 3, sold_without_sale: 0, booked_expenses: 1, booked_purchases: 1 };
const GIVEN = { kind: "giveaway", move_date: "2026-12-20", note: "", binder_serial: null, entry_status: "posted" };
const LOW_VALUE = {
  cards: 940,
  cost_cents: 9400,
  moves: [
    { ...GIVEN, id: 2, cards: -40, cost_cents: -400, show_id: 7 },
    { ...GIVEN, id: 1, cards: -20, cost_cents: -200, show_id: null },
  ],
};

const AVOIDABLE = {
  costs: [
    { kind: "lost_card", card_id: 8, description: "TEST lost card", on: "2026-12-05", amount_cents: 750 },
    { kind: "high_fees", card_id: 9, description: "TEST cheap card", on: "2026-12-01", amount_cents: 410 },
  ].map((cost, index) => ({ ...cost, price_cents: index ? 600 : null, note: index ? "" : "lost in mail" })),
  notes: [
    { id: 1, kind: "lesson", text: "TEST thin envelopes", amount_cents: null, about_id: null },
    { id: 2, kind: "cost", text: "TEST something new", amount_cents: 100, about_id: null },
  ],
};

let sales = SALES;
let check = CHECK;
let sent: unknown[] = [];
let putPaths: string[] = [];
const NO_GOALS = {
  ...{ sales: null, profit: null, cards: null, days: null },
  ...{ gross: null, margin: null, average: null, fee_rate: null },
};
/** What the server keeps, by period, as the goals are saved. */
let goals: Record<string, Record<string, number | null>> = {};
const openBooks = vi.fn();
const openInventory = vi.fn();
const tile = (label: string) => screen.getByText(label, { selector: ".perf-tile-label" }).closest("button")!;

const openPage = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("performance", () => {
  const open = async (more = {}) => {
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      const url = new URL(path, "http://test");
      const period = url.searchParams.get("period") ?? "month";
      if (init?.method === "POST" && path.endsWith("/expense-notes")) {
        sent.push(JSON.parse(String(init.body)));
        return new Response("{}");
      }
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        sent.push(body);
        putPaths.push(path);
        if (url.pathname.endsWith("/goals")) {
          goals[period] = { ...NO_GOALS, ...goals[period], ...body };
          return new Response(JSON.stringify(goals[period]));
        }
        return new Response("{}");
      }
      const { date_from: from, date_to: to } = Object.fromEntries(url.searchParams);
      if (url.pathname.endsWith("/summary")) return new Response(JSON.stringify(SUMMARY));
      if (url.pathname.endsWith("/low-value")) return new Response(JSON.stringify(LOW_VALUE));
      if (url.pathname.endsWith("/avoidable-costs")) return new Response(JSON.stringify(AVOIDABLE));
      if (url.pathname.endsWith("/data-check")) return new Response(JSON.stringify(check));
      if (url.pathname.endsWith("/goals")) return new Response(JSON.stringify(goals[period] ?? NO_GOALS));
      if (url.pathname.endsWith("/expenses") && check.booked_expenses) return new Response(JSON.stringify(EXPENSES));
      if (url.pathname.endsWith("/profit-and-loss")) return new Response(JSON.stringify(profitAndLoss(from)));
      if (url.pathname.endsWith("/beside-profit")) return new Response(JSON.stringify(BESIDE));
      if (url.pathname.includes("/outside-analytics/"))
        return new Response('{"state":"not_connected","error":"","figures":{},"show_title":"","show_date":""}');
      if (!url.pathname.endsWith("/performance/sales")) return new Response("[]");
      return new Response(JSON.stringify(sales.filter((one) => one.sold_date >= from && one.sold_date <= to)));
    });
    render(<Performance v={{ openInventory, openBooks, ...more }} />);
    // An empty inventory shows one note instead of the boxes (#199).
    if ("recapToOpen" in more) return;
    if (check.cards === 0) await screen.findByText("The inventory database is empty");
    else await screen.findByText("Transactions", { selector: ".perf-tile-label" });
  };
  beforeEach(() => {
    sales = SALES;
    check = CHECK;
    sent = [];
    putPaths = [];
    goals = {};
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the last 90 days against the 90 before, with related boxes stacked", async () => {
    await open();
    expect(tile("Sales")).toHaveTextContent("$20");
    expect(tile("Sales")).toHaveTextContent("▲ 100%");
    expect(tile("Transactions").parentElement).toBe(tile("Sales").parentElement);
    expect(tile("Gross profit").parentElement).toBe(tile("Net profit").parentElement);
  });

  it("changes the dates from the presets and from exact dates", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: /Last 90 days/ }));
    fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));
    await waitFor(() => expect(tile("Sales")).toHaveTextContent("$10"));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Last 7 days/ }));
    const panel = within(screen.getByRole("dialog"));
    fireEvent.change(panel.getByLabelText("From"), { target: { value: addDays(today, 1) } });
    expect(panel.getByRole("button", { name: "Show these dates" })).toBeDisabled();
    fireEvent.change(panel.getByLabelText("From"), { target: { value: addDays(today, -120) } });
    fireEvent.click(panel.getByRole("button", { name: "Show these dates" }));
    await waitFor(() => expect(tile("Transactions")).toHaveTextContent("3"));
  });

  it("filters the page from the donut and shows everything again", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^TEST A/ }));
    expect(tile("Transactions")).toHaveTextContent("1");
    fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
    expect(tile("Transactions")).toHaveTextContent("2");
  });

  it("lists the sales inside a bar, and opens the inventory from Needs attention", async () => {
    await open();
    fireEvent.click(
      screen.getAllByRole("button", { name: /Sales \$10 · cards cost \$3 · fees \$2 · profit \$5$/ }).at(-1)!,
    );
    expect(screen.getByText("TEST card 1")).toBeInTheDocument();
    expect(screen.queryByText("TEST card 2")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Open inventory" }));
    expect(openInventory).toHaveBeenCalledWith("db");
  });

  it("charts the rates per bar, and lists the sales inside one", async () => {
    sales = [sale(1, 0, "TEST A"), { ...sale(2, 0, "TEST A"), price_cents: 3000, net_cents: 2800, profit_cents: 2500 }];
    await open();
    fireEvent.click(tile("Profit margin"));
    expect(tile("Profit margin")).toHaveAttribute("aria-pressed", "true");
    // $30 profit on $40 of sales, not the two cards' 50% and 83% added up or averaged.
    fireEvent.click(screen.getByRole("button", { name: / 75%$/ }));
    expect(screen.getByText(/2 sold · 75% margin/)).toBeInTheDocument();
    expect(screen.getByText("Net profit split by")).toBeInTheDocument();
    fireEvent.click(tile("Profit per sale"));
    expect(screen.getByText(/2 sold · \$15\.00 profit per sale/)).toBeInTheDocument();
    fireEvent.click(tile("Fee rate"));
    expect(screen.getByText(/2 sold · 10% fee rate/)).toBeInTheDocument();
    fireEvent.click(tile("Days to sell"));
    expect(screen.getByText(/2 sold · 10 d on average to sell/)).toBeInTheDocument();
  });

  it("has no made-up figures: an empty app says what to import or connect everywhere", async () => {
    sales = [];
    check = { cards: 0, recorded_sales: 0, sold_without_sale: 0, booked_expenses: 0, booked_purchases: 0 };
    await open();
    // Said once, with its button in view, instead of in every box (#199).
    await waitFor(() => expect(screen.getAllByText("The inventory database is empty")).toHaveLength(1));
    const opened = vi.fn();
    window.addEventListener(GO_EVENT, (event) => opened((event as CustomEvent).detail), { once: true });
    fireEvent.click(screen.getAllByRole("button", { name: "Bring in a spreadsheet" })[0]);
    expect(opened).toHaveBeenCalledWith({ screen: "inventory", tab: "db", open: "spreadsheet" });
    expect(screen.queryByRole("button", { name: /click to chart/ })).toBeNull();
    expect(await screen.findByText("Requires booked expenses")).toBeInTheDocument();
    openPage("Lots and collections");
    expect(await screen.findByText("The inventory database is empty")).toBeInTheDocument();
    expect(screen.getByText("Requires purchases booked in the app")).toBeInTheDocument();
    openPage("Marketing");
    expect(await screen.findByText(/Figures from eBay will show here/)).toBeInTheDocument();
    openPage("Goals");
    expect(await screen.findByText("The inventory database is empty")).toBeInTheDocument();
    openPage("Sales and profit");
    expect(screen.getAllByRole("button", { name: "Add cards", hidden: true })[0]).toBeInTheDocument();
  });

  it("uses the sales on record, and counts the sold cards that have no date or price", async () => {
    check = { ...CHECK, sold_without_sale: 4 };
    await open();
    expect(tile("Transactions")).toHaveTextContent("2");
    expect(screen.getByText("4 sold cards have no sold date or price")).toBeInTheDocument();
  });

  it("shows what we kept in a month, and opens a running cost in the books", async () => {
    await open();
    openPage("Sales and profit");
    expect(screen.getByText("Which prices earn")).toBeInTheDocument();
    openPage("See what we kept after every cost");
    expect(await screen.findByText(/you spent \$13 to sell \$20, and kept \$7\./)).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /^What we kept \$7\.00/ })).toBeInTheDocument();
    expect(screen.getByText(/2 drafts in/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Running the business/ }));
    fireEvent.click(screen.getByRole("button", { name: "TEST dues" }));
    expect(openBooks).toHaveBeenCalledWith("reports", expect.stringMatching(/^account-transactions_2_\d{4}-\d\d-01_/));

    fireEvent.click(screen.getByRole("button", { name: "Year" }));
    expect(screen.getByRole("columnheader", { name: "Total" })).toBeInTheDocument();
  });

  it("explains one sale from Sales and profit, and closes again (#327)", async () => {
    await open();
    openPage("Sales and profit");
    fireEvent.click(screen.getAllByRole("button", { name: /^Why\?/ })[0]);
    expect(screen.getByRole("region", { name: "About this sale" })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "About this sale" })).toBeNull());
  });

  it("says on Channels which trades the table leaves out", async () => {
    sales = [...SALES, { ...SALES[0], card_id: 99, channel: "trade", sold_date: today }];
    await open();
    openPage("Channels");
    expect(await screen.findByText(/Not in this table: 1 traded card,/)).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Whatnot" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "Trade" })).toBeNull();
  });

  it("sets every sheet sale's channel on Channels with one press", async () => {
    sales = SALES.map((one) => ({ ...one, channel: "unknown" }));
    await open();
    openPage("Channels");
    fireEvent.click(screen.getByRole("button", { name: "Set 2 to eBay" }));
    await waitFor(() => expect(sent).toEqual([{ card_ids: [2, 1], channel: "ebay" }]));
  });

  it("leaves out the sheet sales that are unticked on Channels", async () => {
    sales = SALES.map((one) => ({ ...one, channel: "unknown" }));
    await open();
    openPage("Channels");
    fireEvent.click(screen.getByLabelText("Tick all"));
    expect(screen.getByRole("button", { name: "Tick some cards" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Pick TEST card 1"));
    const choices = within(screen.getByLabelText("Channel")).getAllByRole("option");
    expect(choices.map((choice) => choice.textContent)).toEqual(["eBay", "Whatnot", "In person"]);
    fireEvent.change(screen.getByLabelText("Channel"), { target: { value: "whatnot" } });
    fireEvent.click(screen.getByRole("button", { name: "Set 1 to Whatnot" }));
    await waitFor(() => expect(sent).toEqual([{ card_ids: [1], channel: "whatnot" }]));
  });

  it("adds up the giveaways on Marketing", async () => {
    await open();
    openPage("Marketing");
    const figure = async (label: string) => (await screen.findByText(label)).parentElement;
    expect(await figure("Cards given away")).toHaveTextContent("60");
    expect(await figure("What they cost")).toHaveTextContent("$6.00");
    expect(await figure("Streams")).toHaveTextContent("1");
  });

  it("keeps every box on Fees and expenses before anything is booked", async () => {
    sales = [];
    check = { ...CHECK, recorded_sales: 0, booked_expenses: 0 };
    await open();
    openPage("Fees and expenses");
    const figure = async (label: string) => (await screen.findByText(label)).parentElement;
    expect(await figure("Total")).toHaveTextContent("$0");
    expect(await figure("Out of every $1 sold")).toHaveTextContent("—");
    expect(await figure("Per card sold")).toHaveTextContent("—");
    expect(await figure("Period before")).toHaveTextContent("$0");
    expect(screen.getByText("Fees and expenses, Last 90 days")).toBeInTheDocument();
    expect(screen.getByText("Requires booked expenses")).toBeInTheDocument();
    // The usual expenses are listed at zero in both big boxes.
    expect(screen.getAllByText("Shipping and Packaging Supplies")).toHaveLength(2);
  });

  it("fills Fees and expenses with the sheet's fees until they are booked", async () => {
    check = { ...CHECK, booked_expenses: 0 };
    await open();
    openPage("Fees and expenses");
    // Two sales of $10 with $2 of fees each in these dates, and one in the dates before.
    expect(await screen.findAllByText("eBay fees and shipping (spreadsheet)")).toHaveLength(2);
    expect(screen.getByText("Total").parentElement).toHaveTextContent("$4");
    expect(screen.getByText("Out of every $1 sold").parentElement).toHaveTextContent("$0.20");
    expect(screen.getByText("Period before").parentElement).toHaveTextContent("$2");
    expect(screen.getByText(/Selling fees come from your inventory spreadsheet/)).toBeInTheDocument();
    // The other expenses are still missing.
    expect(screen.getByText("Requires booked expenses")).toBeInTheDocument();
  });

  it("lists avoidable costs and lessons, and saves new ones", async () => {
    await open();
    openPage("Fees and expenses");
    const list = within(await screen.findByRole("region", { name: "Avoidable costs" }));
    expect(list.getByText("TEST lost card").closest(".perf-listed")).toHaveTextContent(
      "Dec 5, 2026 · lost in mail$7.50",
    );
    expect(list.getByText("TEST lost card").closest(".perf-listed")).toHaveAttribute("data-open-card", "8");
    expect(list.getByText("TEST cheap card").closest(".perf-listed")).toHaveTextContent("on a $6.00 sale$4.10");
    expect(screen.getByText(/1 lost card that cost us \$7\.50/)).toBeInTheDocument();
    expect(screen.getByText("TEST thin envelopes")).toBeInTheDocument();
    const lesson = screen.getByText("Track every card, and insure the ones over $20").closest(".perf-listed");
    expect(lesson).toHaveTextContent("From 1 cost, $7.50");

    const add = screen.getByRole("button", { name: "Add an avoidable cost" });
    fireEvent.change(screen.getByLabelText("Add an avoidable cost", { selector: "input" }), {
      target: { value: "TEST bubble mailers" },
    });
    fireEvent.change(screen.getByLabelText("What it cost"), { target: { value: "a lot" } });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("What it cost"), { target: { value: "12.50" } });
    fireEvent.click(add);
    const mailers = { kind: "cost", text: "TEST bubble mailers", amount_cents: 1250, about_id: null };
    await waitFor(() => expect(sent).toEqual([mailers]));

    // A cost that no built-in lesson fits asks for one, and the answer is saved with that cost.
    expect(screen.getByText("What do we do differently about “TEST something new”?")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Save this lesson", { selector: "input" }), {
      target: { value: "TEST ask first" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save this lesson" }));
    const answer = { kind: "lesson", text: "TEST ask first", amount_cents: null, about_id: 2 };
    await waitFor(() => expect(sent).toEqual([mailers, answer]));
  });

  it("has nothing to compare all time with on Fees and expenses", async () => {
    await open();
    openPage("Fees and expenses");
    fireEvent.click(screen.getByRole("button", { name: /Last 90 days/ }));
    fireEvent.click(screen.getByRole("button", { name: "All time" }));
    expect(await screen.findByText("All time has nothing before it to compare with.")).toBeInTheDocument();
    expect(screen.getByText("Period before").parentElement).toHaveTextContent("—");
  });

  it("saves a goal in cents on Goals", async () => {
    await open();
    openPage("Goals");
    const box = await screen.findByLabelText("Goal for sales each month");
    fireEvent.change(box, { target: { value: "lots" } });
    expect(within(box.closest("form")!).getByRole("button")).toBeDisabled();
    fireEvent.change(box, { target: { value: "1,500" } });
    fireEvent.click(within(box.closest("form")!).getByRole("button", { name: "Save goal" }));
    await waitFor(() => expect(sent).toEqual([{ sales: 150000 }]));
  });

  it("keeps a goal for the quarter on the server, apart from the monthly one (#262)", async () => {
    localStorage.clear();
    await open();
    openPage("Goals");
    fireEvent.click(await screen.findByRole("button", { name: "Quarter" }));
    const box = await screen.findByLabelText("Goal for cards sold each quarter");
    fireEvent.change(box, { target: { value: "40" } });
    fireEvent.click(within(box.closest("form")!).getByRole("button", { name: "Save goal" }));
    expect(await screen.findByText("of 40")).toBeInTheDocument();
    expect(screen.queryByText(/saved on this computer only/)).toBeNull();
    expect(sent).toEqual([{ cards: 40 }]);
    expect(putPaths).toEqual(["/api/performance/goals?period=quarter"]);
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    expect(await screen.findByLabelText("Goal for cards sold each month")).toHaveValue("");
  });

  it("brings a yearly goal kept in this browser over to the server once, then forgets it (#262)", async () => {
    localStorage.clear();
    localStorage.setItem("cardlot.goals.year", JSON.stringify({ sales: 500000, profit: null }));
    await open();
    openPage("Goals");
    fireEvent.click(await screen.findByRole("button", { name: "Year" }));
    await waitFor(() => expect(sent).toEqual([{ sales: 500000 }]));
    expect(putPaths).toEqual(["/api/performance/goals?period=year"]);
    expect(localStorage.getItem("cardlot.goals.year")).toBeNull();
  });

  it("starts on Goals with the recap whose sticky note was clicked, once", async () => {
    localStorage.clear();
    const recapOpened = vi.fn();
    await open({ recapToOpen: { period: periodBefore(periodOf("quarter", today)), viewer: "Jaren" }, recapOpened });
    expect(await screen.findByRole("dialog", { name: /^Recap of Q\d/ })).toBeInTheDocument();
    expect(recapOpened).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close the recap" }));
    expect(screen.getByRole("button", { name: "Quarter" })).toHaveAttribute("aria-pressed", "true");
    openPage("Marketing");
    openPage("Goals");
    expect(await screen.findByLabelText("Goal for sales each month")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
