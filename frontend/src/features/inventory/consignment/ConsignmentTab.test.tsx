import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
const pile = {
  id: 5,
  name: "TEST their box",
  asking_price_cents: 50,
  left: 180,
  sold: 20,
  price_cents: 1000,
  owner_cents: 800,
  given_back: 0,
  lost: 0,
  lost_owed_cents: 0,
};
const page = {
  consignments: [
    { ...deal, id: 1, direction: "in", name: "TEST Mike", cards: [card(1), card(2)], piles: [pile] },
    { ...deal, id: 2, direction: "out", contact_id: 8, name: "TEST Shop", cards: [card(3)] },
  ],
  balances: [{ contact_id: 7, direction: "in", open_cents: 8000 }],
  payments: [],
};
let openCents = 8000;
let calls: { path: string; body: unknown }[] = [];
const inventoryChanged = vi.fn();

const pageNow = () => ({ ...page, balances: [{ ...page.balances[0], open_cents: openCents }] });

beforeEach(async () => {
  calls = [];
  inventoryChanged.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.body) calls.push({ path, body: JSON.parse(String(init.body)) });
      const changed = { consignment: {}, maybe_on_ebay: path.endsWith("/back") ? ["CL-000001"] : [] };
      return new Response(JSON.stringify(init?.body ? changed : pageNow()));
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
        piles: [],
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

it("records what an owner paid back after a refund", async () => {
  cleanup();
  openCents = -8000;
  render(<ConsignmentTab v={{ cardsAdded: 0, role: "approver", canPost: true, inventoryChanged }} />);
  await screen.findByText("They owe us $80.00");
  openCents = 8000;
  press("They paid us");
  press("Save the payment");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("TEST Mike paid us $80.00."));
  expect(calls[0].body).toMatchObject({ direction: "in", amount_cents: 8000, is_back: true });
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

it("takes in cards kept by count as a pile, without one single card", async () => {
  press("Take in someone's cards");
  type("Whose cards *", "TEST Ann");
  press("+ A pile kept by count");
  type("Name of pile 1", "TEST Ann's box");
  expect(screen.getByRole("alert").textContent).toContain("Give each pile a name and a number of cards");
  type("Cards in pile 1", "1,200");
  type("Asking price per card in pile 1", "0.50");
  press("Take in 1,200 cards");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("1,200 cards taken in for TEST Ann."));
  expect(calls[0].body).toMatchObject({
    cards: [],
    piles: [{ name: "TEST Ann's box", cards: 1200, asking_price_cents: 50 }],
  });
});

it("shows what became of a pile, and gives cards of it back", async () => {
  expect(screen.getByText("20 cards sold for $10.00, theirs $8.00.")).toBeTruthy();
  press("Give some back");
  type("How many cards *", "181");
  expect(screen.getByRole("alert").textContent).toBe("Only 180 cards left.");
  type("How many cards *", "80");
  press("Give them back");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("80 cards given back to TEST Mike."));
  expect(calls[0]).toMatchObject({ path: "/api/inventory/low-value/back", body: { pile_id: 5, cards: 80 } });
});

it("marks cards of a pile lost with what we owe for them", async () => {
  fireEvent.click(within(screen.getByRole("group", { name: "TEST their box" })).getByText("Lost or damaged"));
  type("How many cards *", "5");
  type("What happened *", "TEST water");
  type("What we owe them for all of these *", "3");
  press("Mark as lost");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("5 cards marked lost. We owe TEST Mike $3.00."));
  expect(calls[0]).toMatchObject({
    path: "/api/inventory/low-value/lost",
    body: { pile_id: 5, cards: 5, owed_cents: 300, note: "TEST water" },
  });
});
