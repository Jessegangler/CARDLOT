import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi, type Account, type BankRule } from "../api";
import { BankRulesScreen } from "./BankRulesScreen";

const RULE: BankRule = {
  id: 3,
  pattern: "USPS",
  account_id: 9,
  description: "postage",
  account_code: "5300",
  account_name: "Postage",
};
const POSTAGE = { id: 9, code: "5300", name: "Postage", active: true } as Account;

describe("Bank rules", () => {
  beforeEach(() => {
    vi.spyOn(booksApi, "rules").mockResolvedValue([RULE]);
    vi.spyOn(booksApi, "accounts").mockResolvedValue([POSTAGE]);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("changes a rule's text", async () => {
    const update = vi.spyOn(booksApi, "updateRule").mockResolvedValue({ ...RULE, pattern: "STAMPS" });
    render(<BankRulesScreen isApprover go={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Text on the statement line"), { target: { value: "STAMPS" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(3, { pattern: "STAMPS", account_id: 9, description: "postage" }),
    );
  });

  it("deletes a rule", async () => {
    const remove = vi.spyOn(booksApi, "deleteRule").mockResolvedValue({});
    render(<BankRulesScreen isApprover go={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(remove).toHaveBeenCalledWith(3);
  });

  it("only lists rules for someone who isn't the approver", async () => {
    render(<BankRulesScreen isApprover={false} go={vi.fn()} />);
    expect(await screen.findByText("USPS")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New rule" })).toBeNull();
  });
});
