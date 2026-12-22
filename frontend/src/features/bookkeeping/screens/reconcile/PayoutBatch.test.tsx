import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi, type BatchReview, type Entry } from "../../api";
import { approvals, NO_CHOICES, sharedDeposits } from "./batchView";
import { PayoutBatch } from "./PayoutBatch";

const COGS = {
  id: 1,
  reference: "COGS - eBay payout TEST-1",
  source: "cogs",
  total_cents: 700,
  lines: [
    { id: 1, account_code: "5000", account_name: "Cost of Goods Sold", debit_cents: 700, credit_cents: 0 },
    { id: 2, account_code: "1290", account_name: "Card Inventory", debit_cents: 0, credit_cents: 700 },
  ],
} as Entry;

function row(fields: Partial<BatchReview>): BatchReview {
  return {
    file_name: "test.csv",
    payout_ref: "TEST-1",
    payout_date: "2026-12-15",
    net_cents: 2000,
    status: "ready",
    reason: "",
    entries: [COGS],
    deposits: [{ id: 11, line_date: "2026-12-16", description: "EBAY ONE", amount_cents: 2000 }],
    deposit_id: 11,
    ...fields,
  };
}

const TWO_DEPOSITS = [
  { id: 21, line_date: "2026-12-16", description: "EBAY A", amount_cents: 3000 },
  { id: 22, line_date: "2026-12-17", description: "EBAY B", amount_cents: 3000 },
];
const READY = row({});
const PICK = row({ payout_ref: "TEST-2", status: "pick_deposit", deposits: TWO_DEPOSITS, deposit_id: null });
const NO_CARD = row({ payout_ref: "TEST-3", status: "needs_a_look", deposits: [], deposit_id: null });
const BLOCKED = row({
  payout_ref: "",
  file_name: "bad.csv",
  status: "blocked",
  reason: "Not an eBay payout CSV.",
  deposit_id: null,
  entries: [],
});

const FILES = [new File(["a"], "a.csv"), new File(["b"], "b.csv")];

function drop(onBooked = vi.fn()) {
  render(<PayoutBatch onBooked={onBooked} onOpenPayout={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("eBay payout files"), { target: { files: FILES } });
  return onBooked;
}

describe("PayoutBatch", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("reviews the files, then OKs everything that is certain and leaves the rest", async () => {
    vi.spyOn(booksApi, "reviewPayoutBatch").mockResolvedValue([READY, PICK, BLOCKED]);
    const approve = vi
      .spyOn(booksApi, "approvePayoutBatch")
      .mockResolvedValue([{ payout_ref: "TEST-1", reconciled: true, payout_id: 5, problem: "" }]);
    const onBooked = drop();

    expect(await screen.findByText(/EBAY ONE/)).toBeTruthy();
    expect(screen.getByText("Not an eBay payout CSV.")).toBeTruthy();
    expect((screen.getByLabelText("Approve bad.csv") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "OK 1 payout" }));

    expect(await screen.findByText(/1 payout booked and reconciled/)).toBeTruthy();
    expect(approve).toHaveBeenCalledWith(FILES, [{ payout_ref: "TEST-1", line_id: 11 }]);
    expect(onBooked).toHaveBeenCalled();
  });

  it("books a payout once its deposit is picked", async () => {
    vi.spyOn(booksApi, "reviewPayoutBatch").mockResolvedValue([PICK]);
    const approve = vi.spyOn(booksApi, "approvePayoutBatch").mockResolvedValue([]);
    drop();
    const picker = await screen.findByLabelText("Deposit for TEST-2");
    expect((screen.getByRole("button", { name: "OK 0 payouts" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(picker, { target: { value: "22" } });
    fireEvent.click(screen.getByRole("button", { name: "OK 1 payout" }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(FILES, [{ payout_ref: "TEST-2", line_id: 22 }]));
  });

  it("opens a payout to the cost of goods it will post", async () => {
    vi.spyOn(booksApi, "reviewPayoutBatch").mockResolvedValue([READY]);
    drop();
    fireEvent.click(await screen.findByRole("button", { name: /TEST-1/ }));
    expect(screen.getByText("COGS - eBay payout TEST-1")).toBeTruthy();
    expect(screen.getByText("5000 Cost of Goods Sold")).toBeTruthy();
  });

  it("shows the server's reason when the files can't be reviewed", async () => {
    vi.spyOn(booksApi, "reviewPayoutBatch").mockRejectedValue(new Error("Could not reach the server."));
    drop();
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
  });
});

describe("what OK sends", () => {
  it("includes payouts that go to Payouts for a fix, and leaves out the unticked", () => {
    const rows = [READY, PICK, NO_CARD, BLOCKED];
    expect(approvals(rows, NO_CHOICES).map((item) => item.payout_ref)).toEqual(["TEST-1", "TEST-3"]);
    expect(approvals(rows, { ...NO_CHOICES, unticked: new Set(["TEST-1"]) })).toEqual([
      { payout_ref: "TEST-3", line_id: null },
    ]);
  });

  it("notices one deposit picked for two payouts", () => {
    const chosen = [
      { payout_ref: "A", line_id: 1 },
      { payout_ref: "B", line_id: 1 },
      { payout_ref: "C", line_id: null },
      { payout_ref: "D", line_id: null },
    ];
    expect(sharedDeposits(chosen)).toEqual(["A", "B"]);
  });
});
