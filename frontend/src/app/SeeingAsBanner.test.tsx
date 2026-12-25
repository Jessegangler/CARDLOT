import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { setPermissions } from "../lib/whoIsIn";
import { App } from "./App";

let seenBy: string | null;
beforeEach(() => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const person = { id: 2, username: "test-helper", display_name: "", role: "helper", permissions: ["own", "see_team"] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === "/api/auth/me") return reply({ ...person, sign_in_on: true, seen_by: seenBy });
      if (path === "/api/business") return reply({}, 404);
      return new Promise<Response>(() => undefined);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setPermissions(undefined);
});

it("says whose CARDLOT it is, with the way back", async () => {
  seenBy = "test-approver";
  render(<App />);
  expect(await screen.findByText("You see CARDLOT as Test-helper (Helper).")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Go back to your own" })).toBeEnabled();
});

it("isn't there for the person themselves", async () => {
  seenBy = null;
  render(<App />);
  await waitFor(() => expect(screen.getByRole("navigation", { name: "Areas" })).toBeInTheDocument());
  expect(screen.queryByText(/You see CARDLOT as/)).toBeNull();
});
