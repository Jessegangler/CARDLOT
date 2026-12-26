import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { setPermissions } from "../lib/whoIsIn";
import { App } from "./App";

let seenBy: string | null;
/** They may not see CARDLOT as that person any more. */
let refused: boolean;
let stopped: boolean;
beforeEach(() => {
  refused = false;
  stopped = true;
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const person = { id: 2, username: "test-helper", display_name: "", role: "helper", permissions: ["own", "see_team"] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === "/api/auth/see-as") {
        refused = !stopped;
        return stopped ? reply({ stopped }) : reply({ detail: "There is nothing here." }, 404);
      }
      if (path === "/api/auth/me" && refused) return reply({ detail: "Not any more." }, 403);
      if (path === "/api/auth/me") return reply({ ...person, sign_in_on: true, seen_by: seenBy });
      const first = ["/api/business", "/api/business/owners", "/api/workers/names", "/api/team"];
      if (first.includes(path)) return reply({}, 404);
      if (path === "/api/businesses") return reply({ businesses: [{ number: 2, name: "TEST shop 2" }] });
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

it("goes back by itself when they may not look as that person any more", async () => {
  seenBy = null;
  refused = true;
  render(<App />);
  expect(await screen.findByRole("navigation", { name: "Areas" })).toBeInTheDocument();
  expect(screen.queryByText(/You see CARDLOT as/)).toBeNull();
});

it("asks for a business when that is why they were refused", async () => {
  refused = true;
  stopped = false;
  render(<App />);
  expect(await screen.findByRole("button", { name: "TEST shop 2" })).toBeInTheDocument();
  expect(screen.queryByRole("navigation", { name: "Areas" })).toBeNull();
});
