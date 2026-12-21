import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../app/App";
import { setAuthToken } from "../../lib/apiClient";

const TEST_USER = { id: 1, username: "test-approver", display_name: "", role: "approver" };

/** A stand-in server with the sign-in screen off. Bulk add itself doesn't call the server. */
function fakeServer(input: RequestInfo | URL): Promise<Response> {
  const signedIn = String(input) === "/api/auth/auto-sign-in";
  const body = signedIn ? { token: "TEST-TOKEN", user: TEST_USER } : { detail: "Not in this test." };
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: signedIn ? 200 : 404,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

/** Opens bulk add with a fresh row at the bottom, and returns that row's title and player boxes. */
async function openBulkAddWithNewRow() {
  render(<App />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Inventory" }))[0]);
  fireEvent.click(await screen.findByRole("button", { name: "Inventory database" }));
  fireEvent.click(await screen.findByRole("button", { name: "+ Add bulk inventory" }));
  fireEvent.click(screen.getByRole("button", { name: "+ Add a card" }));
  const lastBox = (placeholder: string) => screen.getAllByPlaceholderText<HTMLInputElement>(placeholder).at(-1)!;
  return { title: () => lastBox("2025 Topps Chrome - Player #1"), player: () => lastBox("Required") };
}

describe("BulkAddModal", () => {
  beforeEach(() => {
    setAuthToken(null);
    vi.stubGlobal("fetch", vi.fn(fakeServer));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("fills in the player from the card title, and leaves a name typed by hand alone", async () => {
    const row = await openBulkAddWithNewRow();

    fireEvent.change(row.title(), { target: { value: "2024 Prizm Caitlin Clark" } });
    expect(row.player()).toHaveValue("Caitlin Clark");

    fireEvent.change(row.player(), { target: { value: "C. Clark" } });
    fireEvent.change(row.title(), { target: { value: "2024 Prizm Caitlin Clark Silver" } });
    expect(row.player()).toHaveValue("C. Clark");
  });
});
