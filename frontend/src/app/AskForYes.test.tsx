import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BelowLowestBar } from "../features/inventory/sale/BelowLowestBar";
import { postJson } from "../lib/apiClient";
import { AskForYes } from "./AskForYes";

const REQUEST = {
  id: 7,
  serial: "TEST-1",
  description: "TEST card",
  price_cents: 4000,
  lowest_price_cents: 5000,
  asked_by: "test-seller",
};
let sent: [string, unknown][];
let waiting: (typeof REQUEST)[];

beforeEach(() => {
  sent = [];
  waiting = [REQUEST];
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      if (init.method === "GET") return reply(waiting);
      sent.push([path, JSON.parse(String(init.body))]);
      if (path === "/api/sales/below-lowest") return reply(REQUEST, 201);
      if (path.startsWith("/api/sales/below-lowest/")) {
        waiting = [];
        return reply({ saved: true });
      }
      return reply({ detail: "This is below its lowest price.", ask: { card_id: 3, price_cents: 4000 } }, 403);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("offers to ask, and never sends the refused sale again by itself", async () => {
  render(<AskForYes />);
  await expect(postJson("/api/test-sale", {})).rejects.toThrow("This is below its lowest price.");
  fireEvent.click(await screen.findByRole("button", { name: "Ask" }));
  expect(await screen.findByText(/Nothing is sold yet/)).toBeInTheDocument();
  expect(sent).toEqual([
    ["/api/test-sale", {}],
    ["/api/sales/below-lowest", { card_id: 3, price_cents: 4000 }],
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows who can answer what is asked, until they do", async () => {
  render(<BelowLowestBar />);
  expect(await screen.findByText("test-seller")).toBeInTheDocument();
  expect(screen.getByText("$40.00")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Yes" })).toBeNull());
  expect(sent).toEqual([["/api/sales/below-lowest/7/yes", {}]]);
});
