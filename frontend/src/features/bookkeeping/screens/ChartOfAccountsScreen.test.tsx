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

/** A stand-in server with one account; it records every archive request. */
function fakeServer(input: RequestInfo | URL): Promise<Response> {
  const path = String(input);
  if (path.endsWith("/accounts/options"))
    return Promise.resolve(jsonResponse({ account_types: ["Expense"], tax_rates: ["Tax Exempt (0%)"] }));
  if (path.endsWith("/accounts/archive")) return Promise.resolve(jsonResponse({ archived: 1 }));
  return Promise.resolve(jsonResponse([ADVERTISING]));
}

describe("ChartOfAccountsScreen", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(fakeServer)));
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
});
