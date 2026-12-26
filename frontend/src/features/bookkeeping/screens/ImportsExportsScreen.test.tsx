import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi, type Account, type StatementPreview } from "../api";
import { ImportsExportsScreen } from "./ImportsExportsScreen";

describe("Imports and exports", () => {
  beforeEach(() => {
    vi.spyOn(booksApi, "setupStatus").mockResolvedValue({
      accounts: 129,
      xero_history_entries: 0,
      quickbooks_history_entries: 0,
      cards: 0,
      statement_lines: 0,
    });
    vi.spyOn(booksApi, "startingBalances").mockResolvedValue({
      balance_date: null,
      lines: [],
      why_not: "The books already have entries.",
      cards_cost_cents: 0,
      inventory_difference_cents: null,
      cards_account_id: null,
      on_the_way_account_id: null,
      sales_tax_account_id: null,
    });
    vi.spyOn(booksApi, "accountOptions").mockResolvedValue({ account_types: [], kind_by_type: {}, tax_rates: [] });
    vi.spyOn(booksApi, "accounts").mockResolvedValue([
      { id: 1, name: "Test Bank", is_bank: true, active: true },
      { id: 2, name: "Sales", is_bank: false, active: true },
    ] as Account[]);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("sends the Journal Report with what it is and the dates it covers", async () => {
    const upload = vi.spyOn(booksApi, "upload").mockResolvedValue([]);
    render(<ImportsExportsScreen isApprover go={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2025-01-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-31" } });
    const file = new File(["x"], "Journal Report.xlsx");
    fireEvent.change(screen.getByLabelText("File"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() =>
      expect(upload).toHaveBeenCalledWith([file], {
        kind: "xero_journal_report",
        dateFrom: "2025-01-01",
        dateTo: "2026-12-31",
      }),
    );
    expect(await screen.findByText(/129 accounts in the app/)).toBeTruthy();
  });

  it("brings in QuickBooks' past entries once every account has a place", async () => {
    vi.spyOn(booksApi, "accountOptions").mockResolvedValue({
      account_types: [],
      kind_by_type: { Bank: "asset" },
      tax_rates: [],
    });
    const row = { amount_cents: 500, side_known: true };
    const found = { entries: 2, first_day: "2026-01-05", last_day: "2026-02-01" };
    vi.spyOn(booksApi, "previewQuickBooksHistory").mockResolvedValue({
      ...found,
      accounts: [
        { ...row, row: 6, number: "", name: "TEST Income", account_id: 2, new_type: "" },
        { ...row, row: 7, number: "1000", name: "TEST Checking", account_id: null, new_type: "" },
      ],
    });
    const bringIn = vi.spyOn(booksApi, "importQuickBooksHistory").mockResolvedValue(found);
    render(<ImportsExportsScreen isApprover go={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("What are you importing?"), { target: { value: "quickbooks_journal" } });
    expect(screen.queryByRole("button", { name: "Import" })).toBeNull();
    const file = new File(["x"], "journal.xlsx");
    fireEvent.change(await screen.findByLabelText("QuickBooks Journal report"), { target: { files: [file] } });
    const save = await screen.findByRole<HTMLButtonElement>("button", { name: "Bring in 2 entries" });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Where TEST Checking goes"), { target: { value: "new:Bank" } });
    fireEvent.click(save);

    await waitFor(() =>
      expect(bringIn).toHaveBeenCalledWith(file, [
        { row: 6, account_id: 2, new_name: "", new_type: "", new_code: "" },
        { row: 7, account_id: null, new_name: "TEST Checking", new_type: "Bank", new_code: "1000" },
      ]),
    );
    expect(await screen.findByText(/2 entries are in/)).toBeTruthy();
  });

  it("sends a bank statement with its account, and without dates", async () => {
    vi.spyOn(booksApi, "previewStatement").mockResolvedValue({ has_own_importer: true } as StatementPreview);
    const upload = vi.spyOn(booksApi, "upload").mockResolvedValue([]);
    render(<ImportsExportsScreen isApprover go={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("What are you importing?"), { target: { value: "bank_statement" } });
    expect(screen.queryByLabelText("From")).toBeNull();
    const file = new File(["x"], "statement.csv");
    fireEvent.change(screen.getByLabelText("File"), { target: { files: [file] } });
    await screen.findByRole("option", { name: "Test Bank" });
    expect(screen.queryByRole("option", { name: "Sales" })).toBeNull();
    const send = screen.getByRole<HTMLButtonElement>("button", { name: "Import" });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Which account is this for?"), { target: { value: "Test Bank" } });
    fireEvent.click(send);

    await waitFor(() =>
      expect(upload).toHaveBeenCalledWith([file], { kind: "bank_statement", accountName: "Test Bank" }),
    );
  });
});
