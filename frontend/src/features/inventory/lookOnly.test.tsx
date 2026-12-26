// Someone who may look but not sell, such as the accountant, still reads the sales that wait for payment or a fee and
// the Whatnot show being planned (#437), and nothing is saved by looking. Every name and card is made up.

import { MICHIGAN_ON_DAY } from "../../test/michiganTax";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setPermissions } from "../../lib/whoIsIn";
import { NewSaleModal } from "./sale/NewSaleModal";
import { WhatnotShowModal } from "./whatnot/WhatnotShowModal";
import { loadDraft, storeDraft } from "./whatnot/whatnotLogic";

const CARD = { id: 5, serial: "CL-000005", description: "TEST card", cost_cents: 1000, status: "hold", photos: [] };
const ANSWERS: Record<string, unknown> = {
  "/api/sales/waiting": [
    {
      id: 1,
      buyer_name: "TEST Buyer",
      buyer_state: "OH",
      payment_method: "paypal",
      shipping_cents: 0,
      cards: [{ card_id: 5, price_cents: 4000 }],
      total_cents: 4000,
      gone: [],
      version: 1,
      created_at: "2026-12-20T12:00:00Z",
    },
  ],
  "/api/sales/waiting/without-fee": [
    { sale_id: 2, sale_date: "2026-12-19", reference: "TEST sale", payment_method: "venmo", received_cents: 2500 },
  ],
  "/api/inventory/cards/5": CARD,
  "/api/inventory/low-value": { cards: 0, cost_cents: 0, moves: [] },
  "/api/whatnot/plan": {
    name: "TEST stream",
    show_date: "2026-12-30",
    giveaway_cards: 0,
    cards: [{ card_id: 5, listed: "12.00", serial: "CL-000005", description: "TEST card", gone: "" }],
    version: 3,
    updated_at: "2026-12-24T12:00:00Z",
    updated_by: "TEST",
  },
};
let changes: string[];

beforeEach(() => {
  changes = [];
  setPermissions(["see_cards", "see_cost", "see_books"]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      if ((init.method ?? "GET") !== "GET") changes.push(path);
      return new Response(
        JSON.stringify(path.startsWith("/api/business/sales-tax/on/") ? MICHIGAN_ON_DAY : (ANSWERS[path] ?? [])),
        { status: 200 },
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  setPermissions(undefined);
  storeDraft(null);
  vi.unstubAllGlobals();
});

it("shows the unpaid sales and the fees to come, with nothing to save", async () => {
  render(<NewSaleModal v={{ canPost: false, closeSale: vi.fn() }} />);
  expect(await screen.findByText(/Fee not entered yet: 1 sale/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/^Buyer \*/)).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: /TEST Buyer · \$40\.00/ }));

  const price = await screen.findByLabelText("CL-000005 price");
  expect(price).toHaveValue("40.00");
  expect(price).toBeDisabled();
  for (const name of [/Paid: save the sale/, /still waiting/, /Cancel this sale/, "Add the fee"]) {
    expect(screen.queryByText(name)?.closest("button") ?? null).toSatisfy(
      (button: HTMLElement | null) => button === null || button.hasAttribute("hidden"),
    );
  }
  expect(changes).toEqual([]);
});

it("shows the show being planned, and never saves an older plan of this browser over it", async () => {
  storeDraft({ name: "TEST older", date: "2026-12-01", cards: [], giveawayCards: 0 });
  const { unmount } = render(<WhatnotShowModal v={{ closeWhatnot: vi.fn() }} />);
  expect(await screen.findByDisplayValue("TEST stream")).toBeDisabled();
  expect(screen.getByLabelText("CL-000005 listed price")).toHaveValue("12.00");
  expect(screen.getByText("Save the show")).toHaveAttribute("hidden");
  unmount();
  await waitFor(() => expect(changes).toEqual([]));
  expect(loadDraft()?.name).toBe("TEST older");
});
