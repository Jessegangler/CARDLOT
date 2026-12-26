import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setCollectsSalesTax } from "../../lib/salesTax";
import { SalesTaxCard } from "./SalesTaxCard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setCollectsSalesTax(true);
});

it("sends the rates as typed, and leaves what nobody answered open", async () => {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", async (_path: string, init: RequestInit = {}) => {
    if (init.method === "PUT") sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ home_state: "", states: sent.at(-1) ?? [] }), { status: 200 });
  });
  render(<SalesTaxCard isApprover say={vi.fn()} />);
  await screen.findByText(/You collect none/);
  fireEvent.change(screen.getByLabelText("Add a state"), { target: { value: "CA" } });
  fireEvent.change(screen.getByLabelText("How often you file"), { target: { value: "month" } });
  fireEvent.change(screen.getByLabelText("Rate in %"), { target: { value: "7.25" } });
  fireEvent.change(screen.getByLabelText(/shipping a buyer pays/), { target: { value: "true" } });
  fireEvent.change(screen.getByLabelText(/In a trade/), { target: { value: "false" } });
  fireEvent.click(screen.getByRole("button", { name: "Save sales tax" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual([
    {
      state: "CA",
      files: "month",
      rates: [{ percent: "7.25", from_date: "", place: "" }],
      shipping_taxed: true,
      shows_include_tax: null,
      trade_in_off: false,
    },
  ]);
  expect(screen.getAllByText(/Check with your state or accountant/)).toHaveLength(1);
});
