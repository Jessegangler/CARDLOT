import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PerformanceView } from "./PerformanceView";
import { addDays, todayLocal } from "./dateRange";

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

const CHECK = { cards: 5, sold_without_sale: 0, booked_expenses: 1, booked_purchases: 1 };

let sales = SALES;
let check = CHECK;
const openBooks = vi.fn();
const openInventory = vi.fn();
const tile = (label: string) => screen.getByText(label, { selector: ".perf-tile-label" }).closest("button")!;

describe("performance", () => {
  const open = async () => {
    vi.stubGlobal("fetch", async (path: string) => {
      const url = new URL(path, "http://test");
      const { date_from: from, date_to: to } = Object.fromEntries(url.searchParams);
      if (url.pathname.endsWith("/summary")) return new Response(JSON.stringify(SUMMARY));
      if (url.pathname.endsWith("/data-check")) return new Response(JSON.stringify(check));
      if (!url.pathname.endsWith("/performance/sales")) return new Response("[]");
      return new Response(JSON.stringify(sales.filter((one) => one.sold_date >= from && one.sold_date <= to)));
    });
    render(<PerformanceView v={{ openInventory, openBooks }} />);
    await screen.findByText("Transactions", { selector: ".perf-tile-label" });
  };
  beforeEach(() => {
    sales = SALES;
    check = CHECK;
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
    fireEvent.click(screen.getAllByRole("button", { name: /\$10$/ }).at(-1)!);
    expect(screen.getByText("TEST card 1")).toBeInTheDocument();
    expect(screen.queryByText("TEST card 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open inventory" }));
    expect(openInventory).toHaveBeenCalledWith("db");
  });

  it("has no made-up figures: an empty app says what to import or connect everywhere", async () => {
    sales = [];
    check = { cards: 0, sold_without_sale: 0, booked_expenses: 0, booked_purchases: 0 };
    await open();
    // Ten boxes, the chart, the split and Needs attention.
    expect(screen.getAllByText("Requires the inventory sheet")).toHaveLength(13);
    expect(await screen.findByText("Requires booked expenses")).toBeInTheDocument();
    expect(await screen.findByText("Requires purchases booked in the app")).toBeInTheDocument();
    expect(screen.getAllByText("Requires eBay hookup")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Open Imports and exports", hidden: true })[0]);
    expect(openBooks).toHaveBeenCalledWith("imports");
  });
});
