import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExpenseKinds } from "./ExpenseKinds";

const KINDS = [
  { key: "rent", name: "Rent", account_code: "6300", account: "6300 Rent - Real Estate", hidden: false },
  { key: "unknown", name: "Not sure", account_code: "9000", account: "9000 Clearing Account", hidden: false },
];
const ACCOUNTS = [
  { code: "6300", label: "6300 Rent - Real Estate" },
  { code: "6310", label: "6310 Rent - Other" },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("adds a kind, picks an account and hides one, but keeps where Not sure goes", async () => {
  const fetched = vi.fn(async (path: string, options?: RequestInit) => {
    if (options?.method && options.method !== "GET") return new Response(JSON.stringify(KINDS[0]));
    return new Response(JSON.stringify(path.endsWith("/accounts") ? ACCOUNTS : KINDS));
  });
  vi.stubGlobal("fetch", fetched);
  const sent = () =>
    fetched.mock.calls
      .filter(([, options]) => options?.body)
      .map(([path, options]) => [options?.method, path, JSON.parse(String(options?.body))]);
  render(<ExpenseKinds />);

  await screen.findAllByRole("option", { name: "6310 Rent - Other" });
  expect(screen.getByLabelText("Account of Not sure")).toBeDisabled();
  expect(screen.getByLabelText("Account of Not sure")).toHaveValue("9000");
  expect(screen.queryByRole("button", { name: "Hide Not sure" })).toBeNull();

  fireEvent.change(screen.getByLabelText("Account of Rent"), { target: { value: "6310" } });
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Hide Rent" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Hide Rent" }));
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "Hide Rent" })).toBeEnabled());
  fireEvent.change(screen.getByLabelText("New kind of expense"), { target: { value: "TEST storage" } });
  fireEvent.change(screen.getByLabelText("Account of the new kind"), { target: { value: "6310" } });
  fireEvent.click(screen.getByRole("button", { name: "Add kind" }));

  const path = "/api/bookkeeping/expense-kinds";
  await vi.waitFor(() =>
    expect(sent()).toEqual([
      ["PATCH", `${path}/rent`, { account_code: "6310" }],
      ["PATCH", `${path}/rent`, { hidden: true }],
      ["POST", path, { name: "TEST storage", account_code: "6310" }],
    ]),
  );
});
