import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GO_EVENT } from "../../../lib/goTo";
import { setTeam } from "../../../lib/team";
import { ClaimNotes } from "../../home/ClaimNotes";
import { claimDue, claimStatus } from "./lostCardLogic";
import { LostCards } from "./LostCards";
import type { LostCard, NotReceived } from "./lostCardsApi";

const LOST: LostCard = {
  card_id: 5,
  serial: "CL-000005",
  description: "TEST lost card",
  claim: "to_file",
  owner: "Test partner",
  shipped_on: "2026-11-01",
  claim_from: "2026-12-01",
  claim_by: "2027-01-30",
  came_back_on: null,
};
const OLD: LostCard = {
  ...LOST,
  card_id: 6,
  serial: "CL-000006",
  description: "TEST old loss",
  claim: null,
  shipped_on: null,
  claim_from: null,
  claim_by: null,
};

describe("when a claim is due", () => {
  it("says to wait, to file now, or that it is late", () => {
    expect(claimDue(LOST, "2026-11-30")).toEqual({ state: "early", text: "File it from Dec 1" });
    expect(claimDue(LOST, "2026-12-01")).toEqual({ state: "open", text: "File it now, by Jan 30" });
    expect(claimDue(LOST, "2027-01-30")?.state).toBe("open");
    expect(claimDue(LOST, "2027-01-31")).toEqual({ state: "late", text: "It was due Jan 30" });
  });

  it("is not due once it is filed, when the card is back, or for a card lost before claims were tracked", () => {
    const back = { ...LOST, came_back_on: "2026-12-20" };
    expect([{ ...LOST, claim: "filed" as const }, back, OLD].map((card) => claimDue(card, "2026-12-22"))).toEqual([
      null,
      null,
      null,
    ]);
    expect(claimStatus(back, "2026-12-22")).toContain("Back since Dec 20");
    expect(claimStatus(OLD, "2026-12-22")).toContain("No claim tracked");
  });
});

describe("lost cards on the screen", () => {
  let requests: NotReceived[] = [];
  let sent: { method: string; path: string; body: unknown }[] = [];
  beforeEach(() => {
    sent = [];
    requests = [];
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 22, 12));
    vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
      if (path.endsWith("not-received")) return new Response(JSON.stringify({ requests, problem: "" }));
      if (!init.method || init.method === "GET") return new Response(JSON.stringify([LOST, OLD]));
      sent.push({ method: init.method, path, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ serial: "CL-000007", status: "listed" }));
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("puts a card back only after asking", async () => {
    const onSaved = vi.fn();
    render(<LostCards me="" onSaved={onSaved} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "This card was returned" }))[1]);
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Yes, we have it" }));
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        expect.stringMatching(/^CL-000006 is back in stock, Listed\. If its sale is in the books/),
      ),
    );
    expect(sent).toEqual([{ method: "POST", path: "/api/inventory/lost-cards/6/came-back", body: {} }]);
  });

  it("records a card lost in the mail, and a filed claim", async () => {
    render(<LostCards me="" onSaved={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "I filed the claim" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "A card got lost in the mail" }));
    fireEvent.change(screen.getByLabelText("Serial *"), { target: { value: "cl-000007" } });
    expect(screen.getByRole("button", { name: "Mark it lost" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Day it shipped *"), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark it lost" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map((one) => one.body)).toEqual([
      { claim: "filed" },
      { serial: "cl-000007", shipped_on: "2026-12-10", owner: "" },
    ]);
  });

  it("shows what buyers told eBay, and only a refunded one waits for a person", async () => {
    const order = { opened_on: "2026-12-20", cards: [{ id: 9, serial: "CL-000009", description: "TEST late card" }] };
    requests = [
      { ...order, inquiry_id: "TEST-1", order_id: "TEST-ORDER-1", state: "open" },
      { ...order, inquiry_id: "TEST-2", order_id: "TEST-ORDER-2", state: "look", cards: [] },
    ];
    render(<LostCards me="" onSaved={vi.fn()} />);
    expect(await screen.findAllByText("Buyer says it hasn't arrived")).toHaveLength(2);
    expect(screen.getByText("CL-000009")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].path).toBe("/api/inventory/lost-cards/not-received/TEST-2/done");
  });

  it("puts up a sticky note only for a claim to file, and opens the lost cards from it", () => {
    const opened = vi.fn();
    window.addEventListener(GO_EVENT, opened);
    const partner = { id: "Test partner", name: "Test partner", color: "#475569" };
    setTeam({ members: [{ ...partner, active: false }] }); // who left: then it is everyone's
    render(<ClaimNotes lost={[LOST, OLD]} person="Someone else" canOpen />);
    expect(screen.getByRole("button")).toBeInTheDocument();
    cleanup();
    setTeam({ members: [{ ...partner, active: true }] });
    render(<ClaimNotes lost={[LOST, OLD]} person="Someone else" canOpen />);
    expect(screen.queryByRole("button")).toBeNull();
    render(<ClaimNotes lost={[LOST, OLD]} person="Test partner" canOpen />);
    const note = screen.getByRole("button");
    expect(note).toHaveTextContent("TEST lost card");
    expect(note).toHaveTextContent("File it now, by Jan 30");
    fireEvent.click(note);
    expect(opened.mock.calls[0][0].detail).toEqual({ screen: "inventory", tab: "returns" });
    window.removeEventListener(GO_EVENT, opened);
  });
});
