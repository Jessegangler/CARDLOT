import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { JournalsScreen } from "./JournalsScreen";

const line = { description: "", tax_rate: "Tax Exempt (0%)", card_id: null, contact_id: null };
const LINES = [
  {
    ...line,
    id: 1,
    account_id: 50,
    account_code: "5000",
    account_name: "Cost of Goods Sold",
    debit_cents: 4000,
    credit_cents: 0,
  },
  {
    ...line,
    id: 2,
    account_id: 12,
    account_code: "1290",
    account_name: "Card Inventory",
    debit_cents: 0,
    credit_cents: 4000,
  },
];
const JOURNAL = { xero_journal_id: null, entry_date: "2026-11-02", total_cents: 4000, files: 0, lines: LINES };
const COGS = { ...JOURNAL, id: 1, narration: "COGS TEST-PAYOUT", status: "posted", source: "cogs" };
const BY_HAND = { ...JOURNAL, id: 2, narration: "Supplies fix", status: "posted", source: "manual" };
const DRAFT = { ...JOURNAL, id: 3, narration: "Waiting draft", status: "draft", source: "manual" };

const ACCOUNTS = LINES.map((item) => ({
  id: item.account_id,
  code: item.account_code,
  name: item.account_name,
  active: true,
}));

function fakeServer(input: RequestInfo | URL): Promise<Response> {
  const path = String(input);
  let body: unknown = {};
  if (path.endsWith("/journals")) body = [COGS, BY_HAND, DRAFT];
  else if (path.endsWith("/accounts")) body = ACCOUNTS;
  else if (path.endsWith("/history"))
    body = [{ at: "2026-11-02T15:00:00", username: "test-approver", action: "entry.post", detail: "" }];
  else if (path.endsWith("/receipts")) body = [];
  else if (path.endsWith("/bulk")) body = { changed: 1 };
  else if (path.includes("/entries")) body = { id: 9 };
  return Promise.resolve(
    new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }),
  );
}

function sent(pathEnd: string, method: string) {
  const call = vi
    .mocked(fetch)
    .mock.calls.find(([path, init]) => String(path).endsWith(pathEnd) && init?.method === method);
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
}

describe("JournalsScreen", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(fakeServer)));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens a COGS journal to its debits and credits, with no Edit or Void", async () => {
    render(<JournalsScreen isApprover={true} go={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /COGS TEST-PAYOUT/ }));

    const debit = screen.getByText("5000 Cost of Goods Sold").closest("tr")!;
    expect(within(debit).getByText("$40.00")).toBeTruthy();
    expect(screen.getByText("1290 Card Inventory")).toBeTruthy();
    expect(await screen.findByText(/test-approver/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Void" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reverse" })).toBeTruthy();
  });

  it("posts the ticked drafts from the Draft tab", async () => {
    render(<JournalsScreen isApprover={true} go={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Draft/ }));
    expect(screen.queryByText("Supplies fix")).toBeNull();
    fireEvent.click(screen.getByLabelText("Tick Waiting draft"));
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    expect(sent("/journals/bulk", "POST")).toEqual({ action: "post", entry_ids: [3] });
  });

  it("offers Void only for journals written by hand", async () => {
    render(<JournalsScreen isApprover={true} go={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: /Posted/ }));
    expect((screen.getByLabelText("Tick COGS TEST-PAYOUT") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Tick Supplies fix"));
    fireEvent.click(screen.getByRole("button", { name: "Void" }));
    expect(sent("/journals/bulk", "POST")).toEqual({ action: "void", entry_ids: [2] });
  });

  it("does not send a journal that does not balance, then posts it once it does", async () => {
    render(<JournalsScreen isApprover={true} go={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "New manual journal" }));
    await screen.findAllByRole("option", { name: "1290 Card Inventory" });
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type("Journal title", "TEST count fix");
    type("Date", "2026-12-01");
    type("Account on line 1", "50");
    type("Debit on line 1", "10");
    type("Account on line 2", "12");
    type("Credit on line 2", "9");
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    expect(screen.getByRole("alert").textContent).toContain("$1.00 apart");
    expect(sent("/entries", "POST")).toBeUndefined();

    type("Credit on line 2", "10");
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() =>
      expect(sent("/entries", "POST")).toMatchObject({
        reference: "TEST count fix",
        post_now: true,
        lines: [
          { account_id: 50, debit_cents: 1000, description: "TEST count fix" },
          { account_id: 12, credit_cents: 1000 },
        ],
      }),
    );
  });

  it("lets a partner look but not change", async () => {
    render(<JournalsScreen isApprover={false} go={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Supplies fix/ }));
    expect(screen.getByText("5000 Cost of Goods Sold")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New manual journal" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});
