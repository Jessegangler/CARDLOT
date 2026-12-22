import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { booksApi, type AccountComparison, type XeroComparison } from "../api";
import { CompareWithXero } from "./CompareWithXero";

const MATCHING: AccountComparison = {
  code: "4000",
  name: "TEST Sales",
  in_xero: true,
  in_cardlot: true,
  matches: true,
  xero: { balance_cents: -80000, month_cents: -50000 },
  cardlot: { balance_cents: -80000, month_cents: -50000 },
  difference_cents: 0,
  month_difference_cents: 0,
  xero_entries: [],
  cardlot_entries: [],
};
const ONE_CENT_OFF: AccountComparison = {
  ...MATCHING,
  code: "6030",
  name: "TEST Bank Fees",
  matches: false,
  xero: { balance_cents: 1234, month_cents: 1234 },
  cardlot: { balance_cents: 1235, month_cents: 1235 },
  difference_cents: 1,
  month_difference_cents: 1,
  xero_entries: [{ entry_date: "2026-12-09", reference: "Xero journal 3", amount_cents: 1234, has_match: false }],
  cardlot_entries: [{ entry_date: "2026-12-09", reference: "TEST fee", amount_cents: 1235, has_match: false }],
};
const ONLY_IN_XERO: AccountComparison = {
  ...ONE_CENT_OFF,
  code: "6999",
  name: "TEST Old Account",
  in_cardlot: false,
  month_difference_cents: 0,
};

async function compare(...accounts: AccountComparison[]) {
  const result: XeroComparison = {
    month_from: "2026-12-01",
    date_to: "2026-12-31",
    first_journal_date: "2026-01-05",
    last_journal_date: "2026-12-30",
    accounts,
  };
  const call = vi.spyOn(booksApi, "compareWithXero").mockResolvedValue(result);
  render(<CompareWithXero isApprover />);
  const file = new File(["x"], "Xero to Dec 31.xlsx");
  fireEvent.change(screen.getByLabelText("First day of your books"), { target: { value: "2026-01-01" } });
  fireEvent.change(screen.getByLabelText("Compare on"), { target: { value: "2026-12-31" } });
  fireEvent.change(screen.getByLabelText("Xero Journal Report"), { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "Compare" }));
  await waitFor(() => expect(call).toHaveBeenCalledWith(file, "2026-01-01", "2026-12-31"));
  return screen.findByRole("status");
}

describe("Compare with Xero", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("says when every account matches", async () => {
    expect(await compare(MATCHING)).toHaveTextContent("All 1 accounts match to the cent on Dec 31, 2026");
    expect(screen.queryByRole("button", { name: /Show/ })).toBeNull();
  });

  it("shows both sides' entries of an account that is one cent off", async () => {
    expect(await compare(ONE_CENT_OFF, MATCHING)).toHaveTextContent("1 of 2 accounts do not match");
    const row = screen.getByRole("row", { name: /6030 TEST Bank Fees/ });
    expect(within(row).getAllByText("0.01")).toHaveLength(2);
    fireEvent.click(within(row).getByRole("button", { name: "Show December" }));
    expect(screen.getByText(/Xero journal 3/)).toHaveTextContent("not in CARDLOT");
    expect(screen.getByText(/TEST fee/)).toHaveTextContent("not in Xero");
  });

  it("shows an account only one side has, and says when the difference is older", async () => {
    await compare(ONLY_IN_XERO);
    expect(screen.getByText(/only in Xero/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show December" }));
    expect(screen.getByText(/this difference is from before then/)).toBeInTheDocument();
  });

  it("shows the server's reason for refusing a file", async () => {
    vi.spyOn(booksApi, "compareWithXero").mockRejectedValue(new Error("The file stops at Nov 30, 2026"));
    render(<CompareWithXero isApprover />);
    const file = new File(["x"], "TEST.xlsx");
    fireEvent.change(screen.getByLabelText("Xero Journal Report"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The file stops at Nov 30, 2026");
  });

  it("is only for the approver", () => {
    render(<CompareWithXero isApprover={false} />);
    expect(screen.queryByRole("button", { name: "Compare" })).toBeNull();
  });
});
