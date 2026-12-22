import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StillLiveOnEbay } from "./StillLiveOnEbay";
import { loadStillLive, tickEnded, type StillLive } from "./stillLiveApi";

vi.mock("./stillLiveApi", () => ({ loadStillLive: vi.fn(), tickEnded: vi.fn() }));

const row: StillLive = {
  id: 3,
  card_id: 7,
  serial: "CL-000007",
  description: "2025 TEST Chrome Sam Testman #1",
  how: "sold in person or at a card show",
  left_at: "2026-12-22T15:00:00Z",
  ebay_item_id: "123456789012",
  link: "https://www.ebay.com/itm/123456789012",
  say: "This card is live on eBay. End the listing now.",
};

describe("Still live on eBay", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("links each card to its listing and takes it off once ended", async () => {
    vi.mocked(loadStillLive).mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
    vi.mocked(tickEnded).mockResolvedValue({ ended: true });
    render(<StillLiveOnEbay />);
    expect(await screen.findByRole("link", { name: /Open the listing/ })).toHaveAttribute("href", row.link);
    expect(screen.getByText(/1 card left us/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("The listing is ended"));
    await waitFor(() => expect(tickEnded).toHaveBeenCalledWith(3));
    expect(await screen.findByText(/No card that left us/)).toBeInTheDocument();
  });

  it("sends a card without an item number to the seller's listings", async () => {
    vi.mocked(loadStillLive).mockResolvedValue([
      {
        ...row,
        ebay_item_id: "",
        link: "https://www.ebay.com/sh/lst/active",
        say: "This card is marked Listed. Check eBay.",
      },
    ]);
    render(<StillLiveOnEbay />);
    expect(await screen.findByRole("link", { name: /Open my eBay listings/ })).toBeInTheDocument();
  });
});
