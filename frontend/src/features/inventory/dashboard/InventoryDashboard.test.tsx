import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { InventoryDashboard } from "./InventoryDashboard";
import type { InventorySummary } from "./summaryApi";
import { ageBars, bestAndWorstLots, signedCents, sportBars, tiles } from "./summaryLogic";

const EMPTY: InventorySummary = {
  cards_in_stock: 0,
  cost_in_stock_cents: 0,
  low_value: { cards: 0, cost_cents: 0 },
  cards_listed: 0,
  listed_value_cents: 0,
  listed_without_price: 0,
  sold_this_month: { cards: 0, sales_cents: 0, profit_cents: 0 },
  sell_through_percent: null,
  average_days_to_sell: null,
  attention: { listed_too_long: 0, hold_unassigned: 0, at_grader: 0, whatnot_awaiting_payout: 0 },
  stock_by_age: [],
  stock_by_sport: [],
  recently_added: [],
  lot_returns: [],
  next_grading_return: null,
  next_show: null,
};

function serverAnswers(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("inventory dashboard", () => {
  it("shows the server's figures", async () => {
    serverAnswers({
      ...EMPTY,
      cards_in_stock: 14,
      cost_in_stock_cents: 3900,
      recently_added: [{ id: 7, serial: "CL-000007", description: "TEST Rookie" }],
      lot_returns: [{ lot: "TEST lot", return_percent: -50 }],
    });
    render(<InventoryDashboard v={{}} />);
    expect(await screen.findByText("$39.00")).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "CL-000007 · TEST Rookie" })).toBeInTheDocument();
    expect(screen.getByText("−50%")).toBeInTheDocument();
  });

  it("shows the reason and no figures when the server refuses", async () => {
    serverAnswers({ detail: "Please sign in." }, 401);
    render(<InventoryDashboard v={{}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Please sign in.");
    expect(screen.queryByText("Cards in stock")).not.toBeInTheDocument();
  });
});

describe("inventory summary wording", () => {
  it("shows a dash for figures that cannot be known yet", () => {
    const values = Object.fromEntries(tiles(EMPTY).map((tile) => [tile.label, tile.value]));
    expect(values["Sell-through, 90 days"]).toBe("—");
    expect(values["Avg days to sell"]).toBe("—");
  });

  it("shows the low-value cards apart, and only when there are some", () => {
    const labels = (summary: InventorySummary) => tiles(summary).map((tile) => tile.label);
    expect(labels(EMPTY)).not.toContain("Low-value cards");
    const tile = tiles({ ...EMPTY, low_value: { cards: 9500, cost_cents: 47500 } }).find(
      (each) => each.label === "Low-value cards",
    );
    expect(tile).toMatchObject({ value: "9,500", note: "kept by count · $475.00" });
  });

  it("shows losses with a minus sign", () => {
    expect([signedCents(-179), signedCents(850)]).toEqual(["−$1.79", "$8.50"]);
  });

  it("sizes bars against the biggest one", () => {
    const ages = [
      { label: "0-30 d", cards: 10 },
      { label: "31-60 d", cards: 5 },
    ];
    expect(ageBars({ ...EMPTY, stock_by_age: ages }).map((bar) => bar.height)).toEqual(["120px", "60px"]);
    const sports = [
      { sport: "Hockey", cost_cents: 2000 },
      { sport: "", cost_cents: 500 },
    ];
    const bars = sportBars({ ...EMPTY, stock_by_sport: sports });
    expect(bars.map((bar) => `${bar.label} ${bar.width}`)).toEqual(["Hockey 100%", "No sport 25%"]);
  });

  it("keeps the two best and two worst lots", () => {
    const returns = [90, 40, 0, -10, -60].map((percent) => ({ lot: `Lot ${percent}`, return_percent: percent }));
    const labels = bestAndWorstLots({ ...EMPTY, lot_returns: returns }).map((lot) => lot.label);
    expect(labels).toEqual(["+90%", "+40%", "−10%", "−60%"]);
  });
});
