import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GradingTab } from "./GradingTab";

const card = (id: number) => ({ id, serial: `CL-00000${id}`, description: `TEST card ${id}`, added_cents: 2500 });
const entry = { id: 5, entry_date: "2026-10-01", reference: "Grading: SGC", status: "posted" };
const page = {
  submissions: [
    {
      id: 3,
      grader: "PSA",
      sent_date: "2026-01-01",
      expected_return: "2026-02-01",
      cards: [card(1), card(2)],
      returned: 1,
      entry,
    },
  ],
  without_details: [{ entry, cards: [card(4)] }],
};
let calls: { path: string; method?: string; body: unknown }[] = [];
const inventoryChanged = vi.fn();

beforeEach(async () => {
  calls = [];
  inventoryChanged.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.body) calls.push({ path, method: init.method, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(init?.body ? {} : page));
    }),
  );
  render(<GradingTab v={{ cardsAdded: 0, inventoryChanged }} />);
  await screen.findByText("3 cards out");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const press = (name: string, nth = 0) => fireEvent.click(screen.getAllByRole("button", { name })[nth]);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("shows what is late and what is already back", () => {
  expect(screen.getByText(/days late/)).toBeTruthy();
  expect(screen.getByText(/1 card already back/)).toBeTruthy();
});

it("takes in the ticked cards with their grade and cert number", async () => {
  press("Mark received");
  type("CL-000001 grade", "10");
  type("CL-000001 cert number", "TEST9");
  type("Date back", "2026-12-20");
  fireEvent.click(screen.getByRole("checkbox", { name: /CL-000002/ }));
  press("Put 1 card back on Hold");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("1 card back from the grader and on Hold."));
  expect(calls).toEqual([
    {
      path: "/api/inventory/grading/received",
      method: "POST",
      body: { returned_date: "2026-12-20", cards: [{ card_id: 1, grade: "10", cert_number: "TEST9" }] },
    },
  ]);
});

it("fills in the details of older cards, starting from their entry", async () => {
  press("Fill in details");
  type("Expected back", "2026-12-30");
  press("Save");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalled());
  expect(calls[0]).toEqual({
    path: "/api/inventory/grading",
    method: "POST",
    body: { grader: "SGC", sent_date: "2026-10-01", expected_return: "2026-12-30", card_ids: [4] },
  });
});
