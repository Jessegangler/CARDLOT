import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { setAuthToken } from "../../lib/apiClient";

const USER = { id: 1, username: "test-approver", display_name: "", role: "approver" };
const PURCHASE = "/api/bookkeeping/events/purchase";
let sent: { cards: unknown[]; lot: string }[] = [];

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path === "/api/auth/auto-sign-in") return new Response(JSON.stringify({ token: "TEST-TOKEN", user: USER }));
  if (path === PURCHASE) {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ entry: { id: 1 }, cards: [{ serial: "CL-000001" }], warnings: [] }));
  }
  return new Response(JSON.stringify({ detail: "Not in this test." }), { status: 404 });
}

describe("publishing a bulk add", () => {
  beforeEach(() => {
    sent = [];
    setAuthToken(null);
    vi.stubGlobal("fetch", vi.fn(fakeServer));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("starts empty, says why it can't be saved, then saves the cards on the server", async () => {
    render(<App />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Inventory" }))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Inventory database" }));
    expect(screen.queryByText(/Draft batch/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ Add bulk inventory" }));
    fireEvent.click(screen.getByRole("button", { name: /^Publish/ }));
    expect(screen.getByText("Add at least one card first.")).toHaveAttribute("role", "alert");

    fireEvent.click(screen.getByRole("button", { name: "+ Add a card" }));
    fireEvent.change(screen.getByLabelText("Card 1 player"), { target: { value: "Sam Testman" } });
    fireEvent.click(screen.getByRole("button", { name: /^Publish/ }));
    expect(screen.getByText("Still needs: sport, price")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Sport for all cards"), { target: { value: "Hockey" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. Sag Card Show 3"), { target: { value: "TEST show" } });
    for (const box of [screen.getByLabelText("Paid for the cards *"), screen.getByLabelText("Card 1 price")]) {
      fireEvent.change(box, { target: { value: "5" } });
    }
    fireEvent.click(screen.getByRole("button", { name: /^Publish/ }));
    await waitFor(() => expect(screen.queryByText(/BULK ADD/)).not.toBeInTheDocument());
    expect(sent).toHaveLength(1);
    expect(sent[0].cards[0]).toMatchObject({ description: "Sam Testman", player: "Sam Testman", sport: "Hockey" });
    expect(sent[0].lot).toMatch(/^TEST show, /);
    expect(screen.getByText(/1 card added \(CL-000001\)/)).toBeInTheDocument();
  });
});
