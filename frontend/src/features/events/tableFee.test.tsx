import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { quietShow } from "./quietShow.testData";
import { TableFeeBox } from "./TableFeeBox";

const fee = { entry_id: 5, entry_date: "2026-12-18", reference: "TEST table", cents: 7500 };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("suggests the expenses, links the one that is picked, and shows the profit after it", async () => {
  const fetched = vi.fn(async (_path: string, _options?: RequestInit) => new Response(JSON.stringify([fee])));
  vi.stubGlobal("fetch", fetched);
  const changed = vi.fn();
  const { rerender } = render(<TableFeeBox made={quietShow} changed={changed} />);
  fireEvent.click(await screen.findByRole("button", { name: /TEST table, Dec 18, 2026.*\$75\.00/ }));
  await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  const [path, options] = fetched.mock.calls[1];
  expect([path, options?.method, options?.body]).toEqual([
    "/api/card-shows/2/table-fee",
    "PUT",
    JSON.stringify({ entry_id: 5 }),
  ]);
  rerender(<TableFeeBox made={{ ...quietShow, table_fee: fee, profit_cents: 10000 }} changed={changed} />);
  expect(screen.getByRole("group", { name: "Table fee" })).toHaveTextContent(/Profit after it.*\$25\.00/);
  expect(screen.getByRole("button", { name: "Not this one" })).toBeInTheDocument();
});

it("says where to add it when there is none", async () => {
  vi.stubGlobal("fetch", async () => new Response("[]"));
  render(<TableFeeBox made={quietShow} changed={vi.fn()} />);
  expect(await screen.findByText(/None in the books yet/)).toBeInTheDocument();
});
