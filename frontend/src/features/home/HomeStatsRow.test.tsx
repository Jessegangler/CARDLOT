import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { HomeStatsRow } from "./HomeStatsRow";
import { daysListed, listingsSummary, sortListings } from "./homeStatsLogic";
import type { CardRow } from "../inventory/cards/cardsApi";

const TODAY = "2026-12-07";
const RANGE = { from: "2026-12-01", to: "2026-12-07", label: "TEST week" };

function sale(card_id: number, sold_date: string, price_cents: number, fees_known = true) {
  return {
    card_id,
    serial: `CL-${card_id}`,
    description: `TEST card ${card_id}`,
    sport: "",
    lot: "",
    channel: "ebay",
    sold_date,
    price_cents,
    net_cents: fees_known ? price_cents - 300 : price_cents,
    fees_known,
    cost_cents: 500,
    profit_cents: price_cents - 800,
    days_to_sell: 12,
  };
}
const SALES = [sale(1, "2026-12-02", 1000), sale(2, "2026-12-02", 2000, false), sale(3, "2026-12-05", 4000)];

function listed(id: number, listed_date: string | null, listed_price_cents: number | null): CardRow {
  return {
    id,
    serial: `CL-${id}`,
    description: `TEST listing ${id}`,
    status: "listed",
    cost_cents: 1000,
    group_count: 1,
    lot: "",
    purchase_date: null,
    listed_price_cents,
    listed_date,
    sport: "",
    assigned_to: "",
    location: "",
    times_shown: 0,
  };
}
const LISTED = [
  { ...listed(10, "2026-12-01", 2500), ebay_item_id: "TEST-10" },
  listed(11, "2026-10-01", 900),
  listed(12, null, null),
];

const VIEWS = {
  state: "ready",
  error: "",
  views: { "TEST-10": 1234 },
  since: "2026-11-07",
  until: "2026-12-06",
  left_out: 0,
};

const reply = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json", ...headers } });

function fakeServer(input: RequestInfo | URL): Promise<Response> {
  const path = String(input);
  if (path.startsWith("/api/performance/sales")) return Promise.resolve(reply(SALES));
  if (path === "/api/performance/goals") return Promise.resolve(reply({ sales: null }));
  if (path === "/api/inventory/summary") return Promise.resolve(reply({ cards_listed: LISTED.length }));
  if (path.startsWith("/api/inventory/cards?")) {
    return Promise.resolve(reply(LISTED, { "X-Total-Count": String(LISTED.length) }));
  }
  if (path === "/api/inventory/listed-between?date_from=2026-12-01&date_to=2026-12-07") {
    return Promise.resolve(reply({ listed: 14, sold: 5 }));
  }
  if (path === "/api/performance/listing-views") return Promise.resolve(reply(VIEWS));
  return Promise.resolve(new Response("{}", { status: 404 }));
}

function show(shows = { listings: true, sales: true }) {
  render(<HomeStatsRow range={RANGE} today={TODAY} shows={shows} impressions={null} openPerformance={vi.fn()} />);
}

describe("Home's boxes open (#137)", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(fakeServer)));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens Total sales on the double-clicked bar, with exactly its sales", async () => {
    show();
    fireEvent.doubleClick(await screen.findByRole("img", { name: "Dec 2: $30" }));
    const totals = await screen.findAllByLabelText("Totals");
    expect(totals[0]).toHaveTextContent("$30.00 sold");
    expect(totals[0]).toHaveTextContent("2 cards");
    expect(screen.getByText("TEST card 1")).toBeInTheDocument();
    expect(screen.getByText("TEST card 2")).toBeInTheDocument();
    expect(screen.queryByText("TEST card 3")).not.toBeInTheDocument();
    expect(screen.getByText("fees not known yet")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Current listings" })).toHaveTextContent("3 listed");
  });

  it("swaps with a double-click on the strip, and closes with Escape or the button", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Open Total sales" }));
    expect(await screen.findByText("TEST card 3")).toBeInTheDocument();

    fireEvent.doubleClick(screen.getByRole("region", { name: "Current listings" }));
    expect(await screen.findByText("TEST listing 11")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Total sales" })).toHaveTextContent("$70 sold");
    expect(screen.getByLabelText("Totals")).toHaveTextContent("3 listed");

    fireEvent.doubleClick(screen.getByText("TEST listing 11"));
    expect(screen.getByRole("button", { name: "Close Current listings" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Open Current listings" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open Current listings" }));
    fireEvent.click(await screen.findByRole("button", { name: "Close Current listings" }));
    expect(screen.queryByText("TEST listing 11")).not.toBeInTheDocument();
  });

  it("closes from a double-click on the open box's heading", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Open Total sales" }));
    const box = screen.getByRole("region", { name: "Total sales" });
    fireEvent.doubleClick(within(box).getByText("Total sales"));
    expect(screen.getByRole("button", { name: "Open Total sales" })).toBeInTheDocument();
  });
});

describe("Current listings follows the dates (#268)", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(fakeServer)));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("says what was put up and sold in them, beside what is listed now", async () => {
    show();
    const box = screen.getByRole("region", { name: "Current listings" });
    expect(await within(box).findByText("14")).toBeInTheDocument();
    expect(box).toHaveTextContent("TEST week14 put up for sale, 5 of them sold");
    expect(await within(box).findByRole("img", { name: "3 listed" })).toBeInTheDocument();
  });

  it("shows eBay's views per card when opened, and a dash for a card without any (#395)", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Open Current listings" }));
    expect(await screen.findByText(/Views are eBay's own count, Nov 7 to Dec 6/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /TEST listing 10/ })).toHaveTextContent("1,234eBay views");
    expect(screen.getByRole("button", { name: /TEST listing 11/ })).toHaveTextContent("—eBay views");
  });

  it("leaves out a box that is switched off", () => {
    show({ listings: false, sales: true });
    expect(screen.queryByRole("region", { name: "Current listings" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Total sales" })).toBeInTheDocument();
  });
});

describe("the listed cards", () => {
  it("counts days from the listed date and puts the longest first, with nothing set last", () => {
    expect(daysListed(LISTED[0], TODAY)).toBe(6);
    expect(daysListed(LISTED[2], TODAY)).toBeNull();
    expect(sortListings(LISTED, "days", TODAY).map((card) => card.id)).toEqual([11, 10, 12]);
    expect(sortListings(LISTED, "price", TODAY).map((card) => card.id)).toEqual([10, 11, 12]);
    expect(listingsSummary(LISTED, TODAY)).toEqual({ count: 3, asking: 3400, cost: 3000, long: 1 });
  });
});
