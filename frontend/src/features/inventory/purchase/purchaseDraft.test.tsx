// A New Purchase that was interrupted (#518). Made-up cards only.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSeeingAs } from "../../../lib/whoIsIn";
import { NewPurchaseModal } from "./NewPurchaseModal";
import type { FoundDraft } from "./purchaseDraft";

const FORM = "test-form-0001";
let kept: FoundDraft | null;
let isDown: boolean;
let receiptWorks: boolean;
let bought: { client_id: string; cards: unknown[] }[];
let receipts: string[];
/** `enter_again` of each autosave. */
let sentAgain: boolean[];

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (path.startsWith("/api/purchase-draft")) {
    if (init?.method === "PUT") {
      if (isDown) throw new TypeError("Failed to fetch");
      const { enter_again, ...body } = JSON.parse(String(init.body));
      sentAgain.push(enter_again);
      kept = { ...body, saved_at: "2026-12-24T12:00:00Z", was_saved: false, entry_id: null };
    }
    if (init?.method === "DELETE") kept = null;
    return reply(kept);
  }
  if (path.endsWith("/events/purchase")) {
    bought.push(JSON.parse(String(init?.body)));
    if (kept) kept = { ...kept, was_saved: true, entry_id: 5 };
    return reply({ entry: { id: 5 }, cards: [{ id: 9, serial: "TEST-9" }], warnings: [] });
  }
  if (path.endsWith("/entries/5/receipt")) {
    if (!receiptWorks) return reply({ detail: "The upload stopped." }, 500);
    receipts.push(path);
  }
  if (path.endsWith("/entries/5/receipts")) return reply(receipts);
  return reply({});
}

const closePurchase = vi.fn();
const savePurchase = vi.fn();
const open = () => render(<NewPurchaseModal v={{ role: "approver", canPost: true, closePurchase, savePurchase }} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pickReceipt = () =>
  fireEvent.change(screen.getByLabelText("Receipt photo"), {
    target: { files: [new File(["TEST"], "TEST receipt.jpg", { type: "image/jpeg" })] },
  });

/** Types one whole card and waits until it is kept. */
async function typeAPurchase() {
  open();
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/purchase-draft", expect.anything()));
  type("Vendor *", "TEST show");
  type("Card 1 title", "2025 Topps - Sam Testman");
  type("Card 1 player", "Sam Testman");
  type("Card 1 sport", "Hockey");
  type("Card 1 price", "5");
  type("Card total on the receipt *", "5");
  pickReceipt();
  await screen.findByText(/Kept on the server at/, {}, { timeout: 3000 });
}

describe("an interrupted New Purchase", () => {
  beforeEach(() => {
    [kept, isDown, receiptWorks, bought, receipts, sentAgain] = [null, false, true, [], [], []];
    vi.stubGlobal("fetch", vi.fn(fakeServer));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("goes on where it stopped, with the same id, and is gone once saved", async () => {
    await typeAPurchase();
    const id = kept?.client_id;
    cleanup(); // The tab is lost.

    open();
    expect(await screen.findByText(/unfinished purchase: 1 card from TEST show/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(screen.getByLabelText("Card 1 player")).toHaveValue("Sam Testman");
    expect(screen.getByText(/Pick again: the receipt\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save purchase" }));
    await waitFor(() => expect(savePurchase).toHaveBeenCalled());

    expect(bought).toHaveLength(1);
    expect(bought[0]).toMatchObject({ client_id: id, cards: [{ price_cents: 500, sport: "Hockey" }] });
    expect(kept).toBeNull();
  });

  it("sends only the receipt again when the purchase was saved without it", async () => {
    await typeAPurchase();
    receiptWorks = false;
    fireEvent.click(screen.getByRole("button", { name: "Save purchase" }));
    await waitFor(() => expect(savePurchase).toHaveBeenCalled());
    expect(savePurchase.mock.calls[0][2].join()).toContain("Press Add new inventory to send it again.");
    cleanup();

    receiptWorks = true;
    open();
    expect(await screen.findByText("No receipt is saved with it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    pickReceipt();
    fireEvent.click(screen.getByRole("button", { name: "Send the receipt" }));
    expect(await screen.findByText("The receipt is saved.")).toBeInTheDocument();
    expect(kept).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByLabelText("Vendor *")).toHaveValue("");
    expect([bought.length, receipts.length, kept]).toEqual([1, 1, null]);
  });

  it("asks twice before discarding, and keeps the draft when the offer is closed", async () => {
    const content = { vendor: "TEST show", cards: [], hadReceipt: false };
    kept = { client_id: FORM, content, saved_at: "2026-12-24T12:00:00Z", was_saved: false, entry_id: null };
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(closePurchase).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(kept).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Yes, discard it for good" }));
    expect(await screen.findByLabelText("Vendor *")).toHaveValue("");
    expect([kept, bought]).toEqual([null, []]);
  });

  it("warns before entering a purchase again whose entry was deleted", async () => {
    const content = { vendor: "TEST show", cards: [], hadReceipt: false };
    kept = { client_id: FORM, content, saved_at: "2026-12-24T12:00:00Z", was_saved: true, entry_id: null };
    open();
    expect(await screen.findByText(/Check that nobody has\s+entered it again/)).toBeInTheDocument();
    await new Promise((later) => setTimeout(later, 1200)); // Longer than an autosave waits.
    expect(sentAgain).toEqual([]);
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enter it again" }));
    expect(screen.getByLabelText("Vendor *")).toHaveValue("TEST show");
    await waitFor(() => expect(sentAgain).toEqual([true]), { timeout: 3000 });
    type("Vendor *", "TEST shop");
    await waitFor(() => expect(sentAgain).toEqual([true, false]), { timeout: 3000 });
    expect(bought).toEqual([]);
  });

  it("asks for no draft and keeps none while looking as someone else", async () => {
    setSeeingAs("TEST Ann");
    open();
    type("Vendor *", "TEST show");
    await new Promise((later) => setTimeout(later, 1200)); // Longer than an autosave waits.
    setSeeingAs("");
    expect(vi.mocked(fetch).mock.calls.filter(([path]) => String(path).startsWith("/api/purchase-draft"))).toEqual([]);
    expect(screen.queryByText(/is not kept yet/)).toBeNull();
  });

  it("says so when what is typed can't be kept", async () => {
    isDown = true;
    open();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    type("Vendor *", "TEST show");
    expect(await screen.findByText(/not kept yet/, {}, { timeout: 3000 })).toHaveAttribute("role", "alert");
    expect(kept).toBeNull();
  });
});
