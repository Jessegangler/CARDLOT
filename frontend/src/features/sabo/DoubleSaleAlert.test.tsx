import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DoubleSaleAlert } from "./DoubleSaleAlert";
import { loadDoubleSales, sayCancelled, type DoubleSale } from "./doubleSalesApi";

vi.mock("./doubleSalesApi", () => ({
  loadDoubleSales: vi.fn(),
  sayCancelled: vi.fn(),
  sayRefunded: vi.fn(),
  keepEbayOrder: vi.fn(),
}));

const sale: DoubleSale = {
  id: 4,
  serial: "CL-000007",
  description: "2025 TEST Chrome Sam Testman #1",
  where_sold: "sold at TEST show",
  sold_at: "2026-12-22T19:10:00Z",
  sold_by: "TEST Partner",
  order_id: "TEST-ORDER-1",
  order_cents: 5563,
  ordered_at: "2026-12-22T19:12:00Z",
  other_cards: 0,
  cancelled_at: null,
  refund_failed: false,
  can_tick_refund: false,
};

describe("Sold twice", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("only counts as cancelled after a person says so, and warns about relisting and the rest of the order", async () => {
    vi.mocked(loadDoubleSales).mockResolvedValue({ open: [{ ...sale, other_cards: 2 }], cancels_last_year: 3 });
    vi.mocked(sayCancelled).mockResolvedValue({ open: [], cancels_last_year: 4 });
    render(<DoubleSaleAlert />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel and refund the eBay order" }));
    expect(sayCancelled).not.toHaveBeenCalled();
    expect(screen.getByText(/2 more cards/)).toBeInTheDocument();
    expect(screen.getByText(/Relist item/)).toBeInTheDocument();
    expect(screen.getByText(/by our own count: 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I cancelled it on eBay" }));
    await waitFor(() => expect(sayCancelled).toHaveBeenCalledWith(4));
  });

  it("keeps a failed refund on screen", async () => {
    const failed = { ...sale, cancelled_at: "2026-12-22T19:20:00Z", refund_failed: true, can_tick_refund: true };
    vi.mocked(loadDoubleSales).mockResolvedValue({ open: [failed], cancels_last_year: 1 });
    render(<DoubleSaleAlert />);
    expect(await screen.findByText(/The refund failed on eBay/)).toBeInTheDocument();
  });
});
