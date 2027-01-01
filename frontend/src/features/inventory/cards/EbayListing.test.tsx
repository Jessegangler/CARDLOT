import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BLANK_FACTS } from "./cardFacts";
import type { CardRecord } from "./cardEditLogic";
import { takeOffEbay } from "../../sabo/stillLiveApi";
import { markListedByHand } from "./cardsApi";
import { EbayListing } from "./EbayListing";

vi.mock("../../sabo/stillLiveApi", () => ({ takeOffEbay: vi.fn() }));
vi.mock("./cardsApi", () => ({ markListedByHand: vi.fn() }));

const card: CardRecord = {
  ...BLANK_FACTS,
  id: 7,
  serial: "CL-000007",
  description: "2025 TEST Chrome Sam Testman #1",
  status: "hold",
  cost_cents: 500,
  purchase_fees_cents: null,
  group_count: 1,
  lot: "",
  purchase_date: null,
  listed_price_cents: null,
  listed_date: null,
  sport: "",
  assigned_to: "",
  location: "",
  times_shown: 0,
  sale: null,
  photos: [],
};

describe("a card's eBay listing", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("keeps the link to a listed card", () => {
    const listed = {
      ...card,
      status: "listed",
      listed_price_cents: 3999,
      listed_date: "2026-12-01",
      ebay_item_id: "123456789012",
      ebay_url: "https://www.ebay.com/itm/123456789012",
    };
    render(<EbayListing card={listed} onListed={vi.fn()} />);
    expect(screen.getByRole("link", { name: /See it on eBay/ })).toHaveAttribute("href", listed.ebay_url);
    expect(screen.getByText(/at \$39\.99, listed 2026-12-01/)).toBeInTheDocument();
  });

  it("ends the listing of a card that is still here, after asking", async () => {
    const onListed = vi.fn();
    vi.mocked(takeOffEbay).mockRejectedValueOnce(new Error("TEST")).mockResolvedValue({ ended: true });
    const url = "https://www.ebay.com/itm/123456789012";
    render(<EbayListing card={{ ...card, status: "listed", ebay_url: url }} onListed={onListed} />);
    fireEvent.click(screen.getByText("End the listing"));
    expect(takeOffEbay).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Yes, end it"));
    await screen.findByRole("alert");
    expect(onListed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("End the listing"));
    fireEvent.click(screen.getByText("Yes, end it"));
    await waitFor(() => expect(onListed).toHaveBeenCalledWith(expect.objectContaining({ status: "hold" })));
  });

  it("saves a listing made by hand on eBay", async () => {
    const onListed = vi.fn();
    vi.mocked(markListedByHand).mockResolvedValue({ status: "listed", ebay_item_id: "123456789012" });
    render(<EbayListing card={card} onListed={onListed} />);
    fireEvent.click(screen.getByText("Listed it on eBay myself"));
    const save = screen.getByText("Save the listing");
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("eBay listing link"), {
      target: { value: "https://www.ebay.com/itm/123456789012" },
    });
    fireEvent.change(screen.getByLabelText("Asking price on eBay"), { target: { value: "39.99" } });
    fireEvent.click(save);
    await waitFor(() => expect(onListed).toHaveBeenCalledWith({ status: "listed", ebay_item_id: "123456789012" }));
    expect(markListedByHand).toHaveBeenCalledWith(7, "https://www.ebay.com/itm/123456789012", 3999);
  });

  it("offers nothing for a sold card without a listing", () => {
    const { container } = render(<EbayListing card={{ ...card, status: "sold" }} onListed={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
