import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { DateRangePicker } from "../performance/DateRangePicker";
import { firstRange } from "../performance/dateRange";
import { ListingsBox, SalesBox, type Expandable } from "./HomeStats";

const TODAY = "2026-12-21";
/** A box shown as usual, not opened. */
const NORMAL: Expandable = { mode: "normal", expand: () => undefined, close: () => undefined };
const SALES = [
  { sold_date: "2026-12-18", price_cents: 5000, channel: "ebay" },
  { sold_date: "2026-12-02", price_cents: 1000, channel: "whatnot" },
  { sold_date: "2026-10-05", price_cents: 4000, channel: "ebay" },
];

function Home() {
  const [range, setRange] = useState(() => firstRange(TODAY));
  return (
    <>
      <div role="group" aria-label="Dates">
        <DateRangePicker range={range} today={TODAY} change={setRange} />
      </div>
      <SalesBox range={range} today={TODAY} box={NORMAL} startBar={null} openPerformance={() => undefined} />
    </>
  );
}

/** Picks dates in the date picker, not in the boxes, which have open buttons of their own. */
function choose(label: string) {
  const picker = within(screen.getByRole("group", { name: "Dates" }));
  fireEvent.click(picker.getByRole("button", { expanded: false }));
  fireEvent.click(picker.getByRole("button", { name: label }));
}

describe("Home's boxes", () => {
  let goal: number | null;
  let check: { cards: number; recorded_sales: number; sold_without_sale: number };

  beforeEach(() => {
    goal = 10000;
    check = { cards: 40, recorded_sales: 3, sold_without_sale: 0 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        const { pathname, searchParams } = new URL(path, "http://test");
        const [from, to] = [searchParams.get("date_from") ?? "", searchParams.get("date_to") ?? ""];
        const answers: Record<string, unknown> = {
          "/api/performance/goals": { sales: goal, profit: null, cards: null },
          "/api/performance/sales": SALES.filter((sale) => sale.sold_date >= from && sale.sold_date <= to),
          "/api/inventory/summary": { cards_listed: 12 },
          "/api/inventory/listed-between": { listed: 3, sold: 1 },
          "/api/performance/data-check": { ...check, booked_expenses: 0, booked_purchases: 0 },
        };
        return new Response(JSON.stringify(answers[pathname]));
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("changes the total, the split, the bars and the tag with the dates", async () => {
    render(<Home />);
    const box = within(screen.getByRole("region", { name: "Total sales" }));
    expect(await box.findByRole("img", { name: "$100 sold" })).toBeInTheDocument();
    expect(box.getByText("$90")).toBeInTheDocument();
    expect(box.getByText("Last 90 days")).toBeInTheDocument();
    expect(box.getByText("Week by week")).toBeInTheDocument();

    choose("Last 7 days");
    expect(await box.findByRole("img", { name: "$50 sold" })).toBeInTheDocument();
    expect(box.getByText("Last 7 days")).toBeInTheDocument();
    expect(box.getByText("Day by day")).toBeInTheDocument();
    expect(box.queryByText("Whatnot")).toBeNull();
    // The goal keeps to this month: $60 so far, whatever the dates.
    expect(box.getByText("$60 of $100")).toBeInTheDocument();

    choose("All time");
    expect(await box.findByText("Week by week")).toBeInTheDocument();
    expect(box.getByRole("img", { name: /^Oct 5/ })).toBeInTheDocument();
  });

  it("says so when there are no sales or no goal", async () => {
    goal = null;
    render(<Home />);
    choose("Q1 2026");
    expect(await screen.findByText("No sales from Jan 1 to Mar 31, 2026.")).toBeInTheDocument();
    expect(await screen.findByText(/No goal yet/)).toBeInTheDocument();
  });

  it("says why there are no sales when sold cards have no sold date or price", async () => {
    check = { cards: 40, recorded_sales: 0, sold_without_sale: 7 };
    render(<Home />);
    choose("Q1 2026");
    expect(await screen.findByText("7 sold cards have no sold date or price")).toBeInTheDocument();
  });

  it("says the inventory is empty", async () => {
    check = { cards: 0, recorded_sales: 0, sold_without_sale: 0 };
    render(<Home />);
    choose("Q1 2026");
    expect(await screen.findByText("The inventory database is empty")).toBeInTheDocument();
  });

  it("counts the listed cards, right now", async () => {
    render(<ListingsBox range={firstRange(TODAY)} impressions={null} box={NORMAL} today={TODAY} />);
    expect(await screen.findByRole("img", { name: "12 listed" })).toBeInTheDocument();
    expect(screen.getByText("Right now")).toBeInTheDocument();
  });
});
