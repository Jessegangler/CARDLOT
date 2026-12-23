import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GO_EVENT } from "../../lib/goTo";
import { SatTooLong } from "./SatTooLong";

const PURCHASES = [
  {
    purchase_date: "2024-01-05",
    lot: "TEST show",
    card_ids: [1],
    cards: 1,
    cheap: false,
    words: "3 of the 4 cards from TEST show (January 2024) haven't sold",
    rows: [
      {
        id: 1,
        serial: "CL-000001",
        description: "TEST card",
        status: "listed",
        price_cents: 4000,
        owned: "Owned 1,082 days",
        suggestion: "Try a lower price",
      },
    ],
  },
  { purchase_date: "2024-02-01", lot: "TEST cheap", card_ids: [2], cards: 4, cheap: true, words: "4 cards", rows: [] },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SatTooLong", () => {
  it("names each purchase and opens its cards with Sabo's suggestion", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(PURCHASES), { status: 200 })),
    );
    render(<SatTooLong />);
    expect(await screen.findByText(/3 of the 4 cards from TEST show/)).toBeTruthy();
    expect(screen.getByText(/4 cheap cards have sat too long as well/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Show the cards" })[0]);
    expect(screen.getByText("Try a lower price")).toBeTruthy();
    expect(screen.getByText("Owned 1,082 days")).toBeTruthy();

    const went = vi.fn();
    window.addEventListener(GO_EVENT, went, { once: true });
    fireEvent.click(screen.getAllByRole("button", { name: "Open in Inventory" })[0]);
    expect(went.mock.calls[0][0].detail).toMatchObject({
      watch: "sat_too_long",
      bought: "2024-01-05",
      lot: "TEST show",
    });
  });
});
