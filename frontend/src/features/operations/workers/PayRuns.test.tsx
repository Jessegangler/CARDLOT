import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PayRuns } from "./PayRuns";

const amounts = { gross_cents: 120000, held_back_cents: 18000, employer_tax_cents: 9180, net_cents: 102000 };
const run = { ...amounts, id: 3, paid_on: "2026-11-20", taxes_on: "2026-11-20", waits: false, half_reversed: false };
let runs: object[] = [];
let sent: { method: string; path: string; body: unknown }[] = [];
const say = vi.fn();

beforeEach(() => {
  runs = [run];
  sent = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (path.endsWith("/file")) {
      const later = { ...amounts, paid_on: "2026-12-04", employer_tax_cents: null };
      return Response.json([later, { ...amounts, paid_on: "2026-11-20" }]);
    }
    if (method !== "GET") sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
    return Response.json({ runs, total: amounts });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

it("fills the form in from the file, and says what is still missing by not saving", async () => {
  render(<PayRuns year={2026} hasEmployees say={say} />);
  fireEvent.click(await screen.findByRole("button", { name: "+ New pay run" }));
  fireEvent.change(field("The payroll company's file"), { target: { files: [new File(["TEST"], "TEST.csv")] } });
  await waitFor(() => expect(field("Gross pay, everyone together *").value).toBe("$1,200.00"));
  expect(field("Payday *").value).toBe("2026-12-04");
  const save = screen.getByRole("button", { name: "Save the pay run" });
  expect(save).toBeDisabled(); // the file didn't say what the employer pays
  fireEvent.change(screen.getByLabelText(/has 2 paydays/), { target: { value: "1" } });
  expect(field("Payday *").value).toBe("2026-11-20");
  screen.getByText("$271.80");
  fireEvent.click(save);
  await waitFor(() => expect(say).toHaveBeenCalledWith("The pay run is saved."));
  expect(sent).toMatchObject([
    {
      path: "/api/workers/pay-runs",
      body: {
        paid_on: "2026-11-20",
        taxes_on: null,
        gross_cents: 120000,
        held_back_cents: 18000,
        employer_tax_cents: 9180,
        payment_method: "bank",
        one_withdrawal: false,
      },
    },
  ]);
});

it("takes a pay run back only after asking", async () => {
  render(<PayRuns year={2026} hasEmployees={false} say={say} />);
  fireEvent.click(await screen.findByRole("button", { name: "Undo the pay run of 2026-11-20" }));
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Yes, undo" }));
  await waitFor(() => expect(sent).toMatchObject([{ method: "DELETE", path: "/api/workers/pay-runs/3" }]));
});

it("stays away from a business without employees", async () => {
  runs = [];
  const { container } = render(<PayRuns year={2026} hasEmployees={false} say={say} />);
  await waitFor(() => expect(container.childElementCount).toBe(0));
});
