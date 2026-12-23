import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DoubleSaleAlert } from "./DoubleSaleAlert";
import { cancelOnEbay, loadDoubleSales, sayCancelled, type DoubleSale } from "./doubleSalesApi";

vi.mock("./doubleSalesApi", () => ({
  loadDoubleSales: vi.fn(),
  cancelOnEbay: vi.fn(),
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
  cancel_problem: "",
  can_tick_refund: false,
};

describe("Sold twice", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("cancels on eBay only after a person reads what happens and says yes", async () => {
    const answer = { open: [{ ...sale, other_cards: 2 }], cancels_last_year: 3, can_cancel: true };
    vi.mocked(loadDoubleSales).mockResolvedValue(answer);
    vi.mocked(cancelOnEbay).mockResolvedValue(answer);
    render(<DoubleSaleAlert />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel and refund the eBay order" }));
    expect(cancelOnEbay).not.toHaveBeenCalled();
    expect(screen.getByText(/2 more cards/)).toBeInTheDocument();
    expect(screen.getByText(/can count as a defect.*by our own count: 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel and refund order TEST-ORDER-1" }));
    await waitFor(() => expect(cancelOnEbay).toHaveBeenCalledWith(4));
  });

  it("gives the steps on eBay's page when CARDLOT can't cancel, with the warning about relisting", async () => {
    vi.mocked(loadDoubleSales).mockResolvedValue({ open: [sale], cancels_last_year: 0, can_cancel: false });
    vi.mocked(sayCancelled).mockResolvedValue({ open: [], cancels_last_year: 1, can_cancel: false });
    render(<DoubleSaleAlert />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel and refund the eBay order" }));
    expect(screen.queryByRole("button", { name: /^Yes, cancel/ })).toBeNull();
    expect(screen.getByText(/Relist item/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I cancelled it on eBay" }));
    await waitFor(() => expect(sayCancelled).toHaveBeenCalledWith(4));
  });

  it("shows why a cancel failed, and then the steps on eBay's page", async () => {
    const failed = { ...sale, cancel_problem: "eBay refused: TEST" };
    vi.mocked(loadDoubleSales).mockResolvedValue({ open: [failed], cancels_last_year: 0, can_cancel: true });
    render(<DoubleSaleAlert />);
    expect(await screen.findByText(/ran into a problem: eBay refused: TEST/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel and refund the eBay order" }));
    expect(screen.getByText(/Relist item/)).toBeInTheDocument();
  });

  it("keeps a failed refund on screen", async () => {
    const failed = { ...sale, cancelled_at: "2026-12-22T19:20:00Z", refund_failed: true, can_tick_refund: true };
    vi.mocked(loadDoubleSales).mockResolvedValue({ open: [failed], cancels_last_year: 1, can_cancel: true });
    render(<DoubleSaleAlert />);
    expect(await screen.findByText(/The refund failed on eBay/)).toBeInTheDocument();
  });
});
