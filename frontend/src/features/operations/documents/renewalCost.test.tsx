// What a renewal cost, on its way into the books (#234, part 3). Every paper here is made up.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setOwners } from "../../../lib/owners";
import { OUR_OWNERS } from "../../../test/setup";
import * as expenseApi from "../expense/expenseApi";
import * as kindsApi from "../expense/expenseKindsApi";
import { ExpenseModal } from "../expense/ExpenseModal";
import { expenseForRenewal } from "../expense/expenseLogic";
import { DocumentRow } from "./DocumentRow";
import * as documentsApi from "./documentsApi";
import { RenewForm } from "./ExpiryForms";

const PAPER = {
  id: 7,
  name: "TEST license.pdf",
  folder: "Tax and licenses",
  size: 100,
  content_type: "application/pdf",
  uploaded_by: "Test",
  uploaded_at: "2026-12-20T15:00:00Z",
  url: "/api/documents/7/file",
  expires_on: "2027-12-31",
  days_left: 376,
  renews_every_months: 12,
  renewal_cost_cents: 5000,
  renew_at: "",
  next_expires_on: "2028-12-31",
  cost_account_id: 3,
  cost_account_code: "6290",
  cost_state: "waiting",
  deleted_by: "",
  deleted_at: null,
  earlier_versions: [],
} as documentsApi.CompanyDocument;

function row(document: documentsApi.CompanyDocument, logExpense = vi.fn()) {
  const act = vi.fn((step: () => Promise<unknown>) => step().then(() => undefined));
  render(<DocumentRow document={document} folders={[]} canChange busy={false} act={act} logExpense={logExpense} />);
  return logExpense;
}

describe("what a renewal cost", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("says it waits, and can be paid another way or by an owner", () => {
    const paid = vi.spyOn(documentsApi, "setPaidAnotherWay").mockResolvedValue(PAPER);
    const logExpense = row(PAPER);
    expect(screen.getByText(/The \$50.00 for renewing it isn't in the books yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Paid another way" }));
    expect(paid).toHaveBeenCalledWith(7, true);
    fireEvent.click(screen.getByRole("button", { name: "I paid it myself" }));
    expect(logExpense).toHaveBeenCalledWith(PAPER);
  });

  it("asks nothing once it is booked, or when it was free", () => {
    row({ ...PAPER, cost_state: "booked" });
    expect(screen.getByText("The $50.00 for renewing it is in the books.")).toBeTruthy();
    row({ ...PAPER, id: 8, cost_state: "", renewal_cost_cents: 0 });
    expect(screen.queryByRole("button", { name: "Paid another way" })).toBeNull();
  });

  it("starts the next renewal with the same account, and asks for none when it is free", async () => {
    vi.spyOn(documentsApi, "loadCostAccounts").mockResolvedValue([{ id: 3, label: "6290 TEST Taxes" }]);
    render(<RenewForm document={PAPER} busy={false} close={vi.fn()} renew={vi.fn()} />);
    await screen.findByRole("option", { name: "6290 TEST Taxes" });
    expect(screen.getByLabelText<HTMLSelectElement>("Account the cost goes to").value).toBe("3");
    fireEvent.change(screen.getByLabelText(/What it cost this time/), { target: { value: "0" } });
    expect(screen.queryByLabelText("Account the cost goes to")).toBeNull();
  });

  it("fills in the expense an owner paid, and ties it to the paper", async () => {
    setOwners(OUR_OWNERS);
    const kind = {
      key: "own_test",
      name: "TEST taxes",
      account_code: "6290",
      account: "6290 TEST Taxes",
      hidden: false,
    };
    vi.spyOn(kindsApi, "loadExpenseKinds").mockResolvedValue([kind]);
    const post = vi.spyOn(expenseApi, "postExpense").mockResolvedValue({ entry: { id: 40 } });
    const tie = vi.spyOn(documentsApi, "costIsExpense").mockResolvedValue(PAPER);
    const saveExpense = vi.fn();
    render(<ExpenseModal v={{ expenseStart: expenseForRenewal(PAPER), saveExpense, closeExpense: vi.fn() }} />);
    await screen.findByRole("option", { name: "TEST taxes" });
    fireEvent.change(screen.getByLabelText(/Pay back, or add to capital/), { target: { value: "pay_back" } });
    const owner = screen.queryByLabelText<HTMLSelectElement>(/Which/);
    if (owner && !owner.value) fireEvent.change(owner, { target: { value: OUR_OWNERS[0].key } });
    fireEvent.click(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() => expect(saveExpense).toHaveBeenCalledWith("$50.00", null));
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ category: "own_test", amount_cents: 5000, description: "Renewing TEST license.pdf" }),
    );
    expect(tie).toHaveBeenCalledWith(7, 40);
  });
});
