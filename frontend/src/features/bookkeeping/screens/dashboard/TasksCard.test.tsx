import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { bankAccountLabel } from "../../format";
import { TasksCard } from "./TasksCard";

const BANK_TASK = { account_id: 7, name: "Test Bank", bank_account_number: "000-111-2222", lines_to_reconcile: 13 };

describe("Tasks card", () => {
  afterEach(cleanup);

  it("lists the items to reconcile per bank account and opens Reconcile on that account", () => {
    const go = vi.fn();
    render(<TasksCard reconcileTasks={[BANK_TASK]} payoutsWaiting={1} draftsToPost={0} go={go} />);

    fireEvent.click(screen.getByRole("button", { name: /reconcile 13 items/i }));
    expect(go).toHaveBeenCalledWith("reconcile", 7);
    expect(screen.getByText("Test Bank · xxxx2222")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /review 1 payout,/i }));
    expect(go).toHaveBeenCalledWith("payouts");
    expect(screen.queryByText("Journals")).toBeNull();
  });

  it("says so when nothing is waiting", () => {
    render(<TasksCard reconcileTasks={[]} payoutsWaiting={0} draftsToPost={0} go={vi.fn()} />);
    expect(screen.getByText("Nothing waiting on you.")).toBeTruthy();
  });

  it("shows the account name alone when it has no number", () => {
    expect(bankAccountLabel({ name: "Cash", bank_account_number: "" })).toBe("Cash");
  });
});
