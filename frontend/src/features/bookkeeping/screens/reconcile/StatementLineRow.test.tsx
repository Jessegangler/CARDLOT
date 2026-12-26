import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi, type Account, type FeedLine } from "../../api";
import { StatementLineRow } from "./StatementLineRow";

function account(id: number, name: string, isBank = false): Account {
  return { id, code: isBank ? null : String(id), name, is_bank: isBank, active: true } as Account;
}

const LINE: FeedLine = {
  id: 5,
  account_id: 1,
  account_name: "Test Bank",
  line_date: "2026-12-16",
  description: "ULINE TEST",
  amount_cents: -2500,
  balance_cents: null,
  status: "unmatched",
  matched_entry_ids: [],
  suggestion: null,
  note: "",
  flag: "",
};
const ACCOUNTS = [account(1, "Test Bank", true), account(5300, "Shipping")];
const OTHER_BANKS = [account(2, "Test PayPal", true)];

function renderRow(onReconciled = vi.fn(), isApprover = true, line = LINE) {
  render(
    <StatementLineRow
      line={line}
      accounts={ACCOUNTS}
      otherBanks={OTHER_BANKS}
      contacts={[{ id: 3, name: "Uline", kind: "vendor", state: "", accepts_resale_certificate: false }]}
      isApprover={isApprover}
      onReconciled={onReconciled}
      onOpenPayout={vi.fn()}
    />,
  );
  return onReconciled;
}

describe("statement line on Reconcile", () => {
  beforeEach(() => {
    vi.spyOn(booksApi, "feedLineCandidates").mockResolvedValue([
      { entry_id: 9, entry_date: "2026-12-15", reference: "TEST supplies", amount_cents: -2500 },
    ]);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows money out under Spent and opens Create when nothing was found", () => {
    renderRow();
    expect(screen.getByText("$25.00")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Create" }).getAttribute("aria-selected")).toBe("true");
  });

  it("books a renewed paper's cost with its account, name and year, unless the tick is taken off", async () => {
    const create = vi.spyOn(booksApi, "createFromFeedLine").mockResolvedValue({} as never);
    const suggestion = {
      kind: "renewal",
      label: "TEST license 2027",
      entry_ids: [],
      rule_id: null,
      account_id: 5300,
      document_id: 7,
    };
    const done = renderRow(vi.fn(), true, { ...LINE, suggestion });
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    const coded = { account_id: 5300, description: "TEST license 2027", document_id: 7 };
    expect(create).toHaveBeenLastCalledWith(5, expect.objectContaining(coded));

    fireEvent.click(screen.getByLabelText(/This paid for TEST license 2027/));
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenLastCalledWith(5, expect.not.objectContaining({ document_id: 7 }));
  });

  it("asks to wrap up the card show a payment belongs to, instead of booking it again", () => {
    const show = { kind: "show", label: "TEST show", entry_ids: [], rule_id: null, account_id: null, show_id: 4 };
    renderRow(vi.fn(), true, { ...LINE, suggestion: show });
    expect(screen.getByText(/payment at TEST show/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Wrap up that event" })).toHaveAttribute("href", "#/events/shows/4");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Match", "Discuss"]);
    expect(screen.getByRole("button", { name: "OK" })).toBeDisabled();
  });

  it("opens a PayPal withdrawal as a transfer to the bank, never as an expense", async () => {
    const book = vi.spyOn(booksApi, "createFromFeedLine").mockResolvedValue({} as never);
    const transfer = {
      kind: "transfer",
      label: "Transfer to Test PayPal",
      entry_ids: [],
      rule_id: null,
      account_id: 2,
    };
    const done = renderRow(vi.fn(), true, { ...LINE, flag: "TEST reason", suggestion: transfer });
    expect(screen.getByText("Check first: TEST reason")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));

    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(book).toHaveBeenCalledWith(5, { account_id: 2, description: "Transfer to Test PayPal" });
  });

  it("codes the line to an account with a known contact", async () => {
    const code = vi.spyOn(booksApi, "createFromFeedLine").mockResolvedValue({} as never);
    const done = renderRow();
    fireEvent.change(screen.getByPlaceholderText("Name of the contact"), { target: { value: "uline" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Account" }), { target: { value: "5300" } });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));

    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(code).toHaveBeenCalledWith(5, {
      account_id: 5300,
      description: "ULINE TEST",
      save_rule_pattern: "",
      contact_id: 3,
    });
  });

  it("matches an entry ticked in Find & Match", async () => {
    const match = vi.spyOn(booksApi, "matchFeedLine").mockResolvedValue(LINE);
    renderRow();
    fireEvent.click(screen.getByRole("tab", { name: "Match" }));
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(match).toHaveBeenCalledWith(5, [9]));
  });

  it("books a transfer to another money account", async () => {
    const code = vi.spyOn(booksApi, "createFromFeedLine").mockResolvedValue({} as never);
    renderRow();
    fireEvent.click(screen.getByRole("tab", { name: "Transfer" }));
    fireEvent.click(screen.getByRole("radio", { name: "Test PayPal" }));
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() =>
      expect(code).toHaveBeenCalledWith(5, { account_id: 2, description: "Transfer to Test PayPal" }),
    );
  });

  it("keeps OK off for anyone but the approver", () => {
    renderRow(vi.fn(), false);
    expect((screen.getByRole("button", { name: "OK" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("lets Sabo book an eBay deposit from its payout CSV", async () => {
    const send = vi
      .spyOn(booksApi, "reconcileWithPayoutFile")
      .mockResolvedValue({ reconciled: true, payout: {} as never });
    const onReconciled = vi.fn();
    render(
      <StatementLineRow
        line={{ ...LINE, description: "EBAY COM PAYMENTS", amount_cents: 4103 }}
        accounts={ACCOUNTS}
        otherBanks={OTHER_BANKS}
        contacts={[]}
        isApprover
        onReconciled={onReconciled}
        onOpenPayout={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Match" }));
    const file = new File(["csv"], "payout.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Payout CSV for this deposit"), { target: { files: [file] } });
    await waitFor(() => expect(onReconciled).toHaveBeenCalled());
    expect(send).toHaveBeenCalledWith(5, file);
  });
});
