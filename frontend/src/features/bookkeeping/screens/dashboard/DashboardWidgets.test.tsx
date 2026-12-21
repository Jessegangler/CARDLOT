import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CashInOutChart, NetProfitYearToDate, SalesByChannel } from "./DashboardWidgets";

const FIGURES = { income_cents: 10000, cost_of_sales_cents: 3000, expenses_cents: 8000, net_profit_cents: -1000 };

describe("dashboard widgets", () => {
  afterEach(cleanup);

  it("reads out the month under the pointer, and the latest month otherwise", () => {
    const months = [
      { month: "2026-11", money_in_cents: 4000, money_out_cents: 100 },
      { month: "2026-12", money_in_cents: 10000, money_out_cents: 1500 },
    ];
    const { container } = render(<CashInOutChart months={months} />);
    expect(screen.getByText("December 2026: in $100.00, out $15.00")).toBeTruthy();
    expect(screen.getByText("$140.00")).toBeTruthy(); // cash in, both months
    expect(screen.getByText("-$16.00")).toBeTruthy(); // cash out
    expect(screen.getByText("$124.00")).toBeTruthy(); // difference

    fireEvent.mouseEnter(container.querySelectorAll("g")[0]);
    expect(screen.getByText("November 2026: in $40.00, out $1.00")).toBeTruthy();
  });

  it("shows the year's net profit, income beside expenses, and opens the P&L report", () => {
    const go = vi.fn();
    render(<NetProfitYearToDate month={FIGURES} yearToDate={FIGURES} today="2026-12-21" go={go} />);
    expect(screen.getAllByText("-$10.00").length).toBeGreaterThan(0);
    expect(screen.getByText("Jan 1, 2026 to Dec 21, 2026")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Income $100.00 and expenses $110.00, year to date" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /profit and loss report/i }));
    expect(go).toHaveBeenCalledWith("reports", "profit-and-loss");
  });

  it("explains an empty channel split instead of showing zeros", () => {
    render(<SalesByChannel sales={{ ebay: 0, whatnot: 0 }} />);
    expect(screen.getByText(/no sales with a channel/i)).toBeTruthy();
  });
});
