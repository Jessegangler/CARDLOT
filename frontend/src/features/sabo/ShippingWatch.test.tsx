import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadShipping, markShipped, undoShipped, type Shipment } from "./shippingApi";
import { ShippingWatch } from "./ShippingWatch";

vi.mock("./shippingApi", () => ({ loadShipping: vi.fn(), markShipped: vi.fn(), undoShipped: vi.fn() }));

const row: Shipment = {
  kind: "sale",
  id: 3,
  cards: [
    { serial: "CL-000007", description: "2025 TEST Chrome Sam Testman #1" },
    { serial: "CL-000008", description: "2025 TEST Chrome Pat Testman #2" },
  ],
  channel: "DM or direct sale",
  sold_date: "2026-12-20",
  days_waiting: 3,
  note: "",
  shipped_at: null,
  shipped_by: "",
};
const done = { ...row, shipped_at: "2026-12-23T15:00:00Z", shipped_by: "TEST Partner" };

describe("Shipping watch", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("ships a sale of two cards with one click, and takes it back", async () => {
    vi.mocked(loadShipping)
      .mockResolvedValueOnce({ since: "2026-12-01", to_ship: [row], shipped: [] })
      .mockResolvedValueOnce({ since: "2026-12-01", to_ship: [], shipped: [done] })
      .mockResolvedValue({ since: "2026-12-01", to_ship: [row], shipped: [] });
    render(<ShippingWatch canChange />);
    expect(await screen.findByText("waiting 3 days")).toBeInTheDocument();
    expect(screen.getByText("CL-000008")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Shipped" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "Shipped" })).toBeInTheDocument();
    expect(markShipped).toHaveBeenCalledExactlyOnceWith(row);
    await waitFor(() => expect(undoShipped).toHaveBeenCalledExactlyOnceWith(done));
  });

  it("shows the accountant the list without buttons", async () => {
    vi.mocked(loadShipping).mockResolvedValue({ since: null, to_ship: [row], shipped: [done] });
    render(<ShippingWatch canChange={false} />);
    expect(await screen.findByText("waiting 3 days")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
