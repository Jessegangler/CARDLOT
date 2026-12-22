import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi, type AccountActivity, type ReportedJournal, type Statement } from "../api";
import { transactionsFocus } from "./reports/reportList";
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

const ACTIVITY: AccountActivity = {
  account_id: 50,
  label: "5000 Cost of Goods Sold",
  opening_balance_cents: 5000,
  debit_cents: 2000,
  credit_cents: 0,
  closing_balance_cents: 7000,
  rows: [
    {
      entry_id: 9,
      entry_date: "2026-12-05",
      contact: "",
      description: "",
      reference: "COGS - eBay payout TEST-1",
      debit_cents: 2000,
      credit_cents: 0,
      running_balance_cents: 7000,
      related_accounts: ["1290 Card Inventory", "1210 TEST", "1250 TEST"],
    },
  ],
};

function journal(id: number, reference: string, accountName: string): ReportedJournal {
  const line = { id, account_id: id, account_code: null, account_name: accountName, description: "", tax_rate: "" };
  return {
    id,
    reference,
    entry_date: "2026-12-05",
    total_cents: 500,
    posted_at: null,
    posted_by: "test-approver",
    lines: [{ ...line, debit_cents: 500, credit_cents: 0, card_id: null, contact_id: null }],
  } as unknown as ReportedJournal;
}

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
    vi.spyOn(booksApi, "accounts").mockResolvedValue([]);
    const transactions = vi.spyOn(booksApi, "accountActivity").mockResolvedValue([]);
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

  it("shows an account's lines with where the money went, and opens the entry", async () => {
    vi.spyOn(booksApi, "accounts").mockResolvedValue([]);
    vi.spyOn(booksApi, "accountActivity").mockResolvedValue([ACTIVITY]);
    const entry = vi.spyOn(booksApi, "entry").mockReturnValue(new Promise(() => {}));
    render(<ReportsScreen isApprover={true} go={vi.fn()} focus="account-transactions" />);
    expect(await screen.findByText("1290 Card Inventory and 2 more")).toBeTruthy();
    expect(screen.getByText("Closing balance").closest("tr")?.textContent).toContain("70.00");
    fireEvent.click(screen.getByRole("button", { name: "Dec 5, 2026" }));
    expect(entry).toHaveBeenCalledWith(9);
  });

  it("opens Account Transactions on the account and dates another page asked for", async () => {
    vi.spyOn(booksApi, "accounts").mockResolvedValue([]);
    const activity = vi.spyOn(booksApi, "accountActivity").mockResolvedValue([ACTIVITY]);
    const focus = transactionsFocus(12, { from: "2026-10-01", to: "2026-10-31" });
    render(<ReportsScreen isApprover={true} go={vi.fn()} focus={focus} />);
    expect(await screen.findByText("Closing balance")).toBeTruthy();
    expect(activity).toHaveBeenCalledWith(12, "2026-10-01", "2026-10-31");
  });

  it("lists every entry on the Journal Report and finds one by its account", async () => {
    vi.spyOn(booksApi, "journalReport").mockResolvedValue([
      journal(1, "COGS - eBay payout TEST-1", "Card Inventory"),
      journal(2, "TEST meal", "Meals"),
    ]);
    render(<ReportsScreen isApprover={true} go={vi.fn()} focus="journal-report" />);
    expect(await screen.findByText(/COGS - eBay payout TEST-1/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "meals" } });
    expect(screen.queryByText(/COGS - eBay payout/)).toBeNull();
    expect(screen.getByText(/TEST meal/)).toBeTruthy();
  });
});
