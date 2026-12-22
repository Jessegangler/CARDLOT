import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi, type Statement } from "../api";
import { ReportsScreen } from "./ReportsScreen";

const NONE = { level: 0, amounts: [], account_id: null, code: null, account_type: "" };
const PROFIT_AND_LOSS: Statement = {
  key: "profit-and-loss",
  title: "Profit and Loss",
  period: "December 1, 2026 to December 31, 2026",
  columns: [
    { label: "Dec 2026", date_from: "2026-12-01", date_to: "2026-12-31" },
    { label: "Nov 2026", date_from: "2026-11-01", date_to: "2026-11-30" },
  ],
  rows: [
    { ...NONE, kind: "heading", label: "Income" },
    {
      ...NONE,
      kind: "account",
      label: "Sale of Goods",
      level: 1,
      amounts: [50000, 30000],
      account_id: 4,
      code: "4000",
    },
    { ...NONE, kind: "result", label: "Net Income", amounts: [-15000, 18000] },
  ],
};

describe("ReportsScreen", () => {
  beforeEach(() => {
    vi.spyOn(booksApi, "statement").mockResolvedValue(PROFIT_AND_LOSS);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("lists the reports and opens the one picked", () => {
    const go = vi.fn();
    render(<ReportsScreen isApprover={true} go={go} />);
    fireEvent.change(screen.getByLabelText("Find a report"), { target: { value: "owes" } });
    expect(screen.queryByText("Trial Balance")).toBeNull();
    fireEvent.click(screen.getByText("Balance Sheet"));
    expect(go).toHaveBeenCalledWith("reports", "balance-sheet");
  });

  it("shows periods side by side, losses in brackets", async () => {
    render(<ReportsScreen isApprover={true} go={vi.fn()} focus="profit-and-loss" />);
    expect(await screen.findByText("Nov 2026")).toBeTruthy();
    expect(screen.getByText("(150.00)")).toBeTruthy();
    expect(screen.getByText("180.00")).toBeTruthy();
  });

  it("opens the entries behind the number clicked, for that column's dates", async () => {
    const transactions = vi
      .spyOn(booksApi, "accountTransactions")
      .mockResolvedValue({ account_id: 4, opening_balance_cents: 0, rows: [] });
    render(<ReportsScreen isApprover={true} go={vi.fn()} focus="profit-and-loss" />);
    fireEvent.click(await screen.findByRole("button", { name: "Sale of Goods, Nov 2026: 300.00" }));
    expect(transactions).toHaveBeenCalledWith(4, "2026-11-01", "2026-11-30");
    fireEvent.click(screen.getByRole("button", { name: /Back to Profit and Loss/ }));
    expect(await screen.findByText("Net Income")).toBeTruthy();
  });

  it("asks for the comparison picked and exports the same thing", async () => {
    const download = vi.spyOn(booksApi, "downloadStatement").mockResolvedValue();
    render(<ReportsScreen isApprover={true} go={vi.fn()} focus="balance-sheet" />);
    fireEvent.change(screen.getByLabelText("As of"), { target: { value: "2026-12-31" } });
    fireEvent.change(screen.getByLabelText("Compare with"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("By"), { target: { value: "year" } });
    const asked = { as_of: "2026-12-31", compare: 2, by: "year" };
    await waitFor(() => expect(booksApi.statement).toHaveBeenLastCalledWith("balance-sheet", asked));
    fireEvent.click(screen.getByRole("button", { name: "Excel" }));
    expect(download).toHaveBeenCalledWith("balance-sheet", asked, "xlsx");
  });

  it("waits for a date instead of asking without one", async () => {
    render(<ReportsScreen isApprover={true} go={vi.fn()} focus="trial-balance" />);
    await screen.findByText("Net Income");
    vi.mocked(booksApi.statement).mockClear();
    fireEvent.change(screen.getByLabelText("As of"), { target: { value: "" } });
    expect(screen.getByText("Pick the dates.")).toBeTruthy();
    expect(booksApi.statement).not.toHaveBeenCalled();
  });
});
