import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConsignmentTab } from "./ConsignmentTab";

const deal = {
  contact_id: 7,
  reach: "",
  start_date: "2026-12-01",
  due_date: null,
  fee_basis_points: 2000,
  fee_per_card_cents: null,
  notes: "",
};
const card = (id: number) => ({
  card_id: id,
  serial: `CL-00000${id}`,
  description: `TEST card ${id}`,
  state: "open",
  listed_price_cents: null,
  lowest_price_cents: null,
  ended_date: null,
  lost_owed_cents: 0,
  sold: [],
});
const page = {
  consignments: [
    { ...deal, id: 1, direction: "in", name: "TEST Mike", cards: [card(1), card(2)] },
    { ...deal, id: 2, direction: "out", contact_id: 8, name: "TEST Shop", cards: [card(3)] },
  ],
  balances: [{ contact_id: 7, direction: "in", open_cents: 8000 }],
  payments: [],
};
let calls: { path: string; body: unknown }[] = [];
const inventoryChanged = vi.fn();

beforeEach(async () => {
  calls = [];
  inventoryChanged.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.body) calls.push({ path, body: JSON.parse(String(init.body)) });
      const changed = { consignment: {}, maybe_on_ebay: path.endsWith("/back") ? ["CL-000001"] : [] };
      return new Response(JSON.stringify(init?.body ? changed : page));
    }),
  );
  render(<ConsignmentTab v={{ cardsAdded: 0, role: "approver", canPost: true, inventoryChanged }} />);
  await screen.findByText("TEST Mike");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("takes in someone's cards with the fee and a lowest price", async () => {
  press("Take in someone's cards");
  type("Whose cards *", "TEST Ann");
  type("Date *", "2026-12-20");
  type("Fee", "15");
  type("Their cards *", "TEST rookie");
  press("Add card");
  type("Lowest price for TEST rookie", "40");
  press("Take in 1 card");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("1 card taken in for TEST Ann."));
  expect(calls).toEqual([
    {
      path: "/api/consignments/in",
      body: {
        name: "TEST Ann",
        reach: "",
        start_date: "2026-12-20",
        due_date: null,
        fee_basis_points: 1500,
        fee_per_card_cents: null,
        notes: "",
        cards: [{ description: "TEST rookie", lowest_price_cents: 4000 }],
      },
    },
  ]);
});

it("gives cards back and says which eBay listing to end", async () => {
  fireEvent.click(screen.getByLabelText("Select CL-000001"));
  press("Give 1 back");
  await waitFor(() =>
    expect(inventoryChanged).toHaveBeenCalledWith(
      "1 card given back to TEST Mike. CL-000001 was Listed: end its eBay listing.",
    ),
  );
  expect(calls[0]).toMatchObject({ path: "/api/consignments/1/back", body: { card_ids: [1] } });
});

it("pays an owner what is still owed", async () => {
  press("We paid them");
  press("Save the payment");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("Paid TEST Mike $80.00."));
  expect(calls[0]).toMatchObject({
    path: "/api/consignments/payments",
    body: { contact_id: 7, direction: "in", amount_cents: 8000, payment_method: "bank", post_now: true },
  });
});

it("books what a seller sold for us, with their fee worked out", async () => {
  press("Our cards with others");
  press("They sold it");
  type("Sold for *", "50");
  expect(screen.getByLabelText<HTMLInputElement>("They kept").value).toBe("10.00");
  press("Save the sale");
  await waitFor(() =>
    expect(inventoryChanged).toHaveBeenCalledWith("CL-000003 sold by TEST Shop. They owe us $40.00."),
  );
  expect(calls[0]).toMatchObject({
    path: "/api/consignments/2/sold",
    body: { card_id: 3, price_cents: 5000, fee_cents: 1000, post_now: true },
  });
});
