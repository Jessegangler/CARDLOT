import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChartOfAccountsScreen } from "./ChartOfAccountsScreen";

const ADVERTISING = {
  id: 7,
  code: "6000",
  name: "Advertising",
  kind: "expense",
  xero_type: "Expense",
  description: "Ads and promotion",
  tax_rate: "Tax Exempt (0%)",
  bank_account_number: "",
  is_bank: false,
  active: true,
  ytd_cents: 12345,
  can_delete: true,
  used_by_posting_rules: false,
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

/** A stand-in server with the given accounts, lacking the given posting-rule accounts. */
function fakeServer(accounts: unknown[], missing: string[] = []) {
  return (input: RequestInfo | URL): Promise<Response> => respond(String(input), accounts, missing);
}

function respond(path: string, accounts: unknown[], missing: string[]): Promise<Response> {
  if (path.endsWith("/accounts/options"))
    return Promise.resolve(jsonResponse({ account_types: ["Expense"], tax_rates: ["Tax Exempt (0%)"] }));
  if (path.endsWith("/accounts/posting-rule-check")) return Promise.resolve(jsonResponse({ missing }));
  if (path.endsWith("/accounts/archive")) return Promise.resolve(jsonResponse({ archived: 1 }));
  if (path.endsWith("/accounts/recommended")) return Promise.resolve(jsonResponse({ added: missing }));
  return Promise.resolve(jsonResponse(accounts));
}

describe("ChartOfAccountsScreen", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(fakeServer([ADVERTISING]))));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows each account with its description and YTD", async () => {
    render(<ChartOfAccountsScreen isApprover={true} go={vi.fn()} />);
    expect(await screen.findByText("Advertising")).toBeTruthy();
    expect(screen.getByText("Ads and promotion")).toBeTruthy();
    expect(screen.getByText("$123.45")).toBeTruthy();
  });

  it("archives the ticked accounts", async () => {
    render(<ChartOfAccountsScreen isApprover={true} go={vi.fn()} />);
    fireEvent.click(await screen.findByLabelText("Tick Advertising"));
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));

    const archiveCall = vi.mocked(fetch).mock.calls.find(([path]) => String(path).endsWith("/accounts/archive"));
    expect(JSON.parse(String(archiveCall?.[1]?.body))).toEqual({ account_ids: [7] });
  });

  it("hides the changing buttons from anyone but the approver", async () => {
    render(<ChartOfAccountsScreen isApprover={false} go={vi.fn()} />);
    await screen.findByText("Advertising");
    expect(screen.queryByRole("button", { name: "+ Add Account" })).toBeNull();
    expect(screen.queryByLabelText("Tick Advertising")).toBeNull();
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
  });

  it("offers the Xero import or the recommended chart when the chart is empty", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeServer([])));
    render(<ChartOfAccountsScreen isApprover={true} go={vi.fn()} />);
    expect(await screen.findByText("Your chart of accounts is empty")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import your chart from Xero" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use the recommended chart" }));

    const call = vi.mocked(fetch).mock.calls.find(([path]) => String(path).endsWith("/accounts/recommended"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ posting_rule_accounts_only: false });
  });

  it("warns about accounts the posting rules need and adds only those", async () => {
    vi.stubGlobal("fetch", vi.fn(fakeServer([ADVERTISING], ["Venmo"])));
    render(<ChartOfAccountsScreen isApprover={true} go={vi.fn()} />);
    expect(await screen.findByText("Venmo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add it now" }));

    const call = vi.mocked(fetch).mock.calls.find(([path]) => String(path).endsWith("/accounts/recommended"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ posting_rule_accounts_only: true });
  });
});
