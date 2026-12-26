import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { booksApi, type Account, type FeedLine, type Reconcile, type StatementPreview } from "../api";
import { chartDates, chartPoints, pointAt } from "./bank/balanceChartMath";
import { BankAccountsScreen } from "./BankAccountsScreen";

const ACCOUNTS = [
  { id: 1, name: "Test Bank", bank_account_number: "00001234", is_bank: true, active: true },
  { id: 2, name: "Test Wallet", bank_account_number: "", is_bank: true, active: true },
  { id: 3, name: "Sales", bank_account_number: "", is_bank: false, active: true },
] as Account[];
const BALANCES = [
  { day: "2026-12-20", balance_cents: 10000 },
  { day: "2026-12-21", balance_cents: 7000 },
];

function books(accountId: number): Reconcile {
  const isBank = accountId === 1;
  return {
    account_id: accountId,
    statement_balance_cents: isBank ? 7500 : null,
    statement_date: isBank ? "2026-12-21" : null,
    book_balance_cents: isBank ? 7000 : 0,
    difference_cents: isBank ? 500 : null,
    unmatched_lines: isBank ? [{ id: 1 } as FeedLine, { id: 2 } as FeedLine] : [],
  };
}

describe("BankAccountsScreen", () => {
  beforeEach(() => {
    vi.spyOn(booksApi, "accounts").mockResolvedValue(ACCOUNTS);
    vi.spyOn(booksApi, "accountOptions").mockResolvedValue({
      account_types: ["Bank"],
      kind_by_type: {},
      tax_rates: [],
    });
    vi.spyOn(booksApi, "reconcile").mockImplementation((id) => Promise.resolve(books(id)));
    vi.spyOn(booksApi, "dailyBalances").mockResolvedValue(BALANCES);
    vi.spyOn(booksApi, "bankConnections").mockResolvedValue({ environment: "", connections: [] });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows a card per money account and opens Reconcile from it", async () => {
    const go = vi.fn();
    render(<BankAccountsScreen isApprover={true} go={go} />);
    const bank = within(await screen.findByRole("region", { name: "Test Bank" }));
    expect(bank.getByText("$75.00")).toBeTruthy();
    expect(await bank.findByText("Dec 21, 2026: $70.00")).toBeTruthy();
    fireEvent.click(bank.getByRole("button", { name: "Reconcile 2 items" }));
    expect(go).toHaveBeenCalledWith("reconcile", 1);
    expect(within(screen.getByRole("region", { name: "Test Wallet" })).getByText("No statement yet")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Sales" })).toBeNull();
  });

  it("asks which account a statement is for, and shows why it was refused", async () => {
    vi.spyOn(booksApi, "previewStatement").mockResolvedValue({ has_own_importer: true } as StatementPreview);
    const upload = vi.spyOn(booksApi, "upload").mockRejectedValue(new Error("notes.csv is not a bank statement CSV."));
    render(<BankAccountsScreen isApprover={true} go={vi.fn()} />);
    await screen.findByRole("region", { name: "Test Bank" });
    fireEvent.click(screen.getByRole("button", { name: "Import a bank statement" }));
    expect(screen.queryByLabelText("Choose the statement file")).toBeNull();
    fireEvent.change(screen.getByLabelText("Which account is this for?"), { target: { value: "Test Wallet" } });
    const file = new File(["x"], "notes.csv");
    fireEvent.change(screen.getByLabelText("Choose the statement file"), { target: { files: [file] } });
    expect(await screen.findByText("notes.csv is not a bank statement CSV.")).toBeTruthy();
    expect(upload).toHaveBeenCalledWith([file], { kind: "bank_statement", accountName: "Test Wallet" });
  });

  it("lets only the approver add an account", async () => {
    render(<BankAccountsScreen isApprover={false} go={vi.fn()} />);
    await screen.findByRole("region", { name: "Test Bank" });
    expect(screen.queryByRole("button", { name: "+ Add bank account or credit card" })).toBeNull();
  });
});

describe("the balance chart", () => {
  it("covers 90 days with today", () => {
    expect(chartDates(new Date(2026, 11, 22))).toEqual({ from: "2026-09-24", to: "2026-12-22" });
  });

  it("keeps zero on the scale and puts a higher balance higher up", () => {
    const { points, zeroY } = chartPoints(BALANCES);
    expect(points[0].y).toBeLessThan(points[1].y);
    expect(points[1].y).toBeLessThan(zeroY);
  });

  it("copes with an account that is always at zero", () => {
    const { points } = chartPoints([{ day: "2026-12-21", balance_cents: 0 }]);
    expect(Number.isFinite(points[0].x) && Number.isFinite(points[0].y)).toBe(true);
  });

  it("finds the day under the pointer, and the nearest one past the edge", () => {
    const { points } = chartPoints(BALANCES);
    expect(pointAt(points, 0.1)?.day).toBe("2026-12-20");
    expect(pointAt(points, 1.2)?.day).toBe("2026-12-21");
  });
});
