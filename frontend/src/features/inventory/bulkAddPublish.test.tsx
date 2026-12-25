import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { setAuthToken } from "../../lib/apiClient";

const USER = { id: 1, username: "test-approver", display_name: "", role: "approver" };
const PURCHASE = "/api/bookkeeping/events/purchase";
let sent: { cards: unknown[]; lot: string; client_id: string }[] = [];
let loseAnswer = false;
let savedLot: string | undefined;

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path === "/api/auth/auto-sign-in") return new Response(JSON.stringify({ token: "TEST-TOKEN", user: USER }));
  if (path.endsWith("/filter-choices")) return new Response(JSON.stringify({ lots: ["", "TEST show, Dec 14"] }));
  if (path === PURCHASE) {
    sent.push(JSON.parse(String(init?.body)));
    if (loseAnswer) {
      loseAnswer = false;
      throw new TypeError("Failed to fetch");
    }
    return new Response(
      JSON.stringify({ entry: { id: 1 }, cards: [{ serial: "CL-000001", lot: savedLot }], warnings: [] }),
    );
  }
  return new Response(JSON.stringify({ detail: "Not in this test." }), { status: 404 });
}

describe("publishing a bulk add", () => {
  beforeEach(() => {
    sent = [];
    loseAnswer = false;
    savedLot = undefined;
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
    fireEvent.click(screen.getByRole("button", { name: "+ Add a card" }));
    fireEvent.change(screen.getByLabelText("Card 2 player"), { target: { value: "Pat Testman" } });
    fireEvent.change(screen.getByPlaceholderText("Who we bought from"), { target: { value: "TEST show" } });
    fireEvent.change(screen.getByLabelText("Paid for the cards *"), { target: { value: "10" } });
    for (const name of ["Card 1 price", "Card 2 price"]) {
      fireEvent.change(screen.getByLabelText(name), { target: { value: "5" } });
    }
    fireEvent.click(screen.getByRole("button", { name: /^Publish/ }));
    await waitFor(() => expect(screen.queryByText(/BULK ADD/)).not.toBeInTheDocument());
    expect(sent).toHaveLength(1);
    expect(sent[0].cards[0]).toMatchObject({ description: "Sam Testman", player: "Sam Testman", sport: "Hockey" });
    expect(sent[0].lot).toBe("TEST show Purchase 2");
    expect(screen.getByText(/1 card added \(CL-000001\)/)).toBeInTheDocument();
  });

  it("sends the same id again after a lost answer, and a new one for the next batch (#529)", async () => {
    render(<App />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Inventory" }))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Inventory database" }));
    const publish = () => fireEvent.click(screen.getByRole("button", { name: /^Publish/ }));
    const fillIn = () => {
      fireEvent.click(screen.getByRole("button", { name: "+ Add bulk inventory" }));
      fireEvent.click(screen.getByRole("button", { name: "+ Add a card" }));
      fireEvent.change(screen.getByLabelText("Card 1 player"), { target: { value: "Sam Testman" } });
      fireEvent.change(screen.getByLabelText("Sport for all cards"), { target: { value: "Hockey" } });
      fireEvent.change(screen.getByPlaceholderText("Who we bought from"), { target: { value: "TEST show" } });
      fireEvent.change(screen.getByLabelText("Paid for the cards *"), { target: { value: "5" } });
      fireEvent.change(screen.getByLabelText("Card 1 price"), { target: { value: "5" } });
    };
    const closed = () => expect(screen.queryByText(/BULK ADD/)).not.toBeInTheDocument();

    fillIn();
    loseAnswer = true;
    publish();
    await screen.findByText(/Could not reach the server/);
    publish();
    await waitFor(closed);
    fillIn();
    publish();
    await waitFor(closed);

    const [first, again, next] = sent.map((each) => each.client_id);
    expect(first).toBeTruthy();
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it("names the lot the cards are really in when an earlier try had saved them", async () => {
    render(<App />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Inventory" }))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Inventory database" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Add bulk inventory" }));
    fireEvent.change(screen.getByLabelText("Sport for all cards"), { target: { value: "Hockey" } });
    fireEvent.change(screen.getByPlaceholderText("Who we bought from"), { target: { value: "TEST show" } });
    fireEvent.change(screen.getByLabelText("Paid for the cards *"), { target: { value: "10" } });
    for (const card of [1, 2]) {
      fireEvent.click(screen.getByRole("button", { name: "+ Add a card" }));
      fireEvent.change(screen.getByLabelText(`Card ${card} player`), { target: { value: "Sam Testman" } });
      fireEvent.change(screen.getByLabelText(`Card ${card} price`), { target: { value: "5" } });
    }
    // The server hands back the cards as the first try saved them.
    savedLot = "TEST show Purchase 1";
    fireEvent.click(screen.getByRole("button", { name: /^Publish/ }));

    expect(await screen.findByText(/in the lot TEST show Purchase 1\./)).toBeInTheDocument();
  });
});
