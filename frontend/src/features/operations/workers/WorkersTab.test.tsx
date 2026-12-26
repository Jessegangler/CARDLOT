import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkersTab } from "./WorkersTab";

const YEAR = new Date().getFullYear();
const NOBODY = {
  started_on: null,
  ended_on: null,
  user_id: null,
  w9_on: null,
  earlier_year: null,
  earlier_cents: 0,
  commission_basis_points: 0,
};
const moss = { ...NOBODY, id: 1, name: "TEST Moss", kind: "contractor" };
const pine = { ...NOBODY, id: 2, name: "TEST Pine", kind: "employee" };
const payment = {
  ...{ id: 7, paid_on: `${YEAR}-05-04`, cents: 210000, what_for: "TEST photos", paid_with: "Zelle" },
  ...{ reported_by_others: false, waits: false, entry_id: 70 },
};
const inYear = {
  ...{ worker_id: 1, total_cents: 260000, reported_by_others_cents: 50000, counts_cents: 210000 },
  ...{ needs_1099: true, payments: [payment] },
};
let sent: { method: string; path: string; body: unknown }[] = [];
let workers: object[] = [];
let commissions: object[] = [];
const say = vi.fn();

beforeEach(() => {
  sent = [];
  workers = [moss, pine];
  commissions = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
      return Response.json({});
    }
    if (path === "/api/users") return Response.json([{ id: 5, username: "test-helper", display_name: "" }]);
    if (path === "/api/workers/names") return Response.json([]);
    if (path.startsWith("/api/workers/commission")) return Response.json(commissions);
    if (path.startsWith("/api/workers/pay-runs")) return Response.json({ runs: [], total: {} });
    const contractors = workers.length ? [inYear] : [];
    return Response.json({
      workers,
      year: YEAR,
      limit_cents: 200000,
      limit_checked: true,
      contractors,
      owed: { 2: 2725 },
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("says who needs a 1099-NEC, and takes a payment back only after asking", async () => {
  render(<WorkersTab say={say} />);
  const card = within(await screen.findByRole("article", { name: "TEST Moss" }));
  card.getByText(`1099-NEC for ${YEAR}`);
  card.getByText("No W-9 yet");
  card.getByText(/of it \$500.00 by card, PayPal or Venmo/);
  expect(within(screen.getByRole("article", { name: "TEST Pine" })).queryByText("Log a payment")).toBeNull();
  screen.getByText(/paid \$2,000.00 or more/);
  fireEvent.click(card.getByRole("button", { name: "Undo $2,100.00" }));
  expect(sent).toEqual([]);
  fireEvent.click(card.getByRole("button", { name: "Yes, undo" }));
  await waitFor(() => expect(sent).toEqual([{ method: "DELETE", path: "/api/workers/payments/7", body: null }]));
});

it("logs a payment, and leaves out what PayPal reports", async () => {
  render(<WorkersTab say={say} />);
  fireEvent.click(await screen.findByRole("button", { name: "Log a payment" }));
  type("Amount *", "45");
  type("What for", "TEST booth");
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  type("Paid with *", "paypal");
  expect(screen.getByRole("checkbox")).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Save the payment" }));
  await waitFor(() => expect(say).toHaveBeenCalledWith("The payment is saved."));
  expect(sent).toMatchObject([
    {
      path: "/api/workers/1/payments",
      body: {
        amount_cents: 4500,
        what_for: "TEST booth",
        reported_by_others: true,
        payment: { method: "paypal", partner: null, personal_choice: null },
      },
    },
  ]);
});

it("adds a contractor with what they were paid before", async () => {
  workers = [];
  render(<WorkersTab say={say} />);
  await screen.findByText("Nobody is on the list yet.");
  fireEvent.click(screen.getByRole("button", { name: "+ New worker" }));
  type("Name *", "TEST Moss");
  type("Paid before you logged it here", "1,800");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    method: "POST",
    path: "/api/workers",
    body: { name: "TEST Moss", kind: "contractor", earlier_year: YEAR, earlier_cents: 180000, user_id: null },
  });
});

it("pays an employee back what they are owed", async () => {
  render(<WorkersTab say={say} />);
  const card = within(await screen.findByRole("article", { name: "TEST Pine" }));
  card.getByText("$27.25");
  fireEvent.click(card.getByRole("button", { name: "Pay back" }));
  fireEvent.click(card.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(say).toHaveBeenCalledWith("They are paid back."));
  expect(sent).toMatchObject([
    { path: "/api/workers/2/pay-back", body: { amount_cents: 2725, payment_method: "bank" } },
  ]);
});

it("shows the commission of a month", async () => {
  commissions = [
    { worker_id: 2, name: "TEST Pine", basis_points: 750, sales: 3, sold_cents: 14333, earned_cents: 1075 },
  ];
  render(<WorkersTab say={say} />);
  const box = within(await screen.findByRole("region", { name: "Commission" }));
  box.getByText("7.5%");
  box.getByText("$143.33");
  box.getByText("$10.75");
});
