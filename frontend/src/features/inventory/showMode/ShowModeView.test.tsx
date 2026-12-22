import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShowModeView } from "./ShowModeView";

const show = {
  id: 4,
  client_id: "opened-elsewhere",
  closed: false,
  name: "TEST show",
  show_date: "2026-12-22",
  start_cash_cents: 10000,
  expected_cash_cents: 10000,
  sales: [] as unknown[],
  buys: [],
};
let open: typeof show | null;
let failOnce = false;
let calls: { path: string; body: Record<string, unknown> }[] = [];

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path.includes("/by-serial/")) {
    return new Response(JSON.stringify({ id: 9, serial: "CL-000009", description: "TEST card", status: "hold" }));
  }
  if (!init?.body) return new Response(JSON.stringify(open));
  const body = JSON.parse(String(init.body));
  calls.push({ path, body });
  if (failOnce) {
    failOnce = false;
    return new Response(JSON.stringify({ detail: "Not now." }), { status: 500 });
  }
  if (path.endsWith("/sales")) {
    const line = {
      card_id: 9,
      serial: "CL-000009",
      description: "TEST card",
      count: 1,
      price_cents: 1887,
      was_listed: true,
    };
    const paid = { payment_method: "show_cash", total_cents: 2000, tax_cents: 113 };
    open = { ...show, sales: [{ client_id: body.client_id, ...paid, lines: [line] }] };
  } else if (!path.endsWith("/close")) open = { ...show, client_id: String(body.client_id) };
  return new Response(JSON.stringify(open));
}

beforeEach(() => {
  open = show;
  calls = [];
  failOnce = false;
  vi.stubGlobal("fetch", vi.fn(fakeServer));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("picks up the show another device opened, and closes it", async () => {
  const closeShowMode = vi.fn();
  render(<ShowModeView v={{ closeShowMode, sayShowMode: vi.fn() }} />);
  await screen.findByRole("heading", { name: "TEST show" });
  press("Close");
  type("Cash counted", "100");
  press("Close the show");
  await waitFor(() => expect(closeShowMode).toHaveBeenCalled());
  expect(calls).toEqual([{ path: "/api/card-shows/4/close", body: { counted_cash_cents: 10000 } }]);
});

it("sends a failed sale again with the same id", async () => {
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  type("Serial", "CL-000009");
  press("Find");
  await screen.findByText("TEST card");
  type("Price", "20");
  failOnce = true;
  press("Add sale");
  await screen.findByText("Not now.");
  press("Add sale");
  await screen.findByText("Sold (1)");
  screen.getByText("$20.00 Cash");
  screen.getByText("Marked Listed. Check eBay.");
  expect(calls).toHaveLength(2);
  expect(calls[0].body).toMatchObject({ total_cents: 2000, cards: [{ card_id: 9 }] });
  expect(calls[1]).toEqual(calls[0]);
});

it("brings along a show that was open in this browser", async () => {
  open = null;
  const old = { name: "TEST show", date: "2026-12-22", startCashCents: 10000, sales: [], buys: [] };
  localStorage.setItem("cardlot_open_show", JSON.stringify(old));
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  expect(calls[0]).toMatchObject({ path: "/api/card-shows", body: { name: "TEST show", start_cash_cents: 10000 } });
  expect(localStorage.getItem("cardlot_open_show")).toBeNull();
});

it("empties the form when a sale was saved but its answer got lost", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<ShowModeView v={{}} />);
  await screen.findByRole("heading", { name: "TEST show" });
  type("Serial", "CL-000009");
  press("Find");
  await screen.findByText("TEST card");
  type("Price", "20");
  failOnce = true;
  press("Add sale");
  await screen.findByText("Not now.");
  const line = {
    card_id: 9,
    serial: "CL-000009",
    description: "TEST card",
    count: 1,
    price_cents: 1887,
    was_listed: false,
  };
  const paid = { payment_method: "show_cash", total_cents: 2000, tax_cents: 113 };
  open = { ...show, sales: [{ client_id: calls[0].body.client_id, ...paid, lines: [line] }] };
  await vi.advanceTimersByTimeAsync(5000);
  await screen.findByText("Sold (1)");
  expect(screen.queryByText("Not now.")).toBeNull();
  expect(screen.getByLabelText("Serial")).toHaveValue("");
  vi.useRealTimers();
});
