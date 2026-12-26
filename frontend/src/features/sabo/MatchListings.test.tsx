import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/apiClient";
import { loadEbayStatus } from "../inventory/saboSeller/saboSellerApi";
import { MatchListings } from "./MatchListings";
import { confirmMatches, matchListings, skipListing, type Matches } from "./matchListingsApi";

vi.mock("./matchListingsApi", () => ({ matchListings: vi.fn(), confirmMatches: vi.fn(), skipListing: vi.fn() }));
vi.mock("../inventory/saboSeller/saboSellerApi", () => ({ loadEbayStatus: vi.fn() }));

const card = { id: 7, serial: "CL-000007", description: "2025 TEST Chrome Sam Testman" };
const open = (id: string, title: string, suggestions = [card]) => ({
  ebay_item_id: id,
  title,
  link: `https://ebay.test/itm/${id}`,
  note: "",
  can_pick: true,
  suggestions,
});
const FOUND: Matches = {
  listings: 214,
  matched: [],
  not_sure: [open("110000000001", "TEST one"), open("110000000002", "TEST two")],
  not_in_cardlot: [open("110000000003", "TEST mug", [])],
  skipped: [],
  not_on_ebay: [{ id: 9, serial: "CL-000009", description: "TEST gone from eBay" }],
};

beforeEach(() => {
  vi.mocked(loadEbayStatus).mockResolvedValue({ environment: "production", connected: true, ready_to_list: true });
  vi.mocked(matchListings).mockResolvedValue(FOUND);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function look() {
  render(<MatchListings />);
  fireEvent.click(await screen.findByRole("button", { name: "Look at my eBay listings" }));
  await screen.findByText(/You have 214 listings on eBay/);
  await act(async () => undefined); // the listings show a moment before the clock on them starts
}

it("asks eBay only after a click, and saves only what a person ticked", async () => {
  render(<MatchListings />);
  const button = await screen.findByRole("button", { name: "Look at my eBay listings" });
  expect(matchListings).not.toHaveBeenCalled();
  fireEvent.click(button);
  await screen.findByText(/You have 214 listings on eBay/);
  expect(screen.getByText("TEST gone from eBay")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();

  const [first, second] = screen.getAllByRole("checkbox");
  fireEvent.click(first);
  expect(second).toBeDisabled(); // one card can't be two listings
  vi.mocked(confirmMatches).mockRejectedValueOnce(new ApiError("TEST that listing ended", 400));
  fireEvent.click(screen.getByRole("button", { name: "Save 1 match" }));
  expect(await screen.findByText("TEST that listing ended")).toBeInTheDocument();
  expect(first).toBeChecked();

  vi.mocked(confirmMatches).mockResolvedValue({ ...FOUND, not_sure: [] });
  fireEvent.click(screen.getByRole("button", { name: "Save 1 match" }));
  await waitFor(() => expect(screen.queryByText(/TEST one/)).toBeNull());
  expect(confirmMatches).toHaveBeenLastCalledWith({ "110000000001": card });
});

it("moves a skipped listing to its own list and back", async () => {
  vi.mocked(skipListing).mockResolvedValue({ skipped: true });
  await look();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  const skipped = await screen.findByRole("region", { name: "Skipped" });
  expect(skipListing).toHaveBeenCalledWith("110000000003", true);
  fireEvent.click(within(skipped).getByRole("button", { name: "Don't skip" }));
  expect(await screen.findByRole("region", { name: "On eBay, but not in CARDLOT" })).toHaveTextContent("TEST mug");
});

it("hides the listings an hour after eBay was read, however often something is skipped", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(skipListing).mockResolvedValue({ skipped: true });
  await look();
  await act(() => vi.advanceTimersByTimeAsync(50 * 60 * 1000));
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await screen.findByRole("region", { name: "Skipped" });
  await act(() => vi.advanceTimersByTimeAsync(11 * 60 * 1000));
  expect(screen.queryByText(/You have 214 listings/)).toBeNull();
  expect(screen.queryByText(/TEST one/)).toBeNull();
});

it("hides old listings as soon as someone looks, after the computer slept", async () => {
  await look();
  const later = Date.now() + 7 * 60 * 60 * 1000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(later); // no timer ran meanwhile
  fireEvent(document, new Event("visibilitychange"));
  expect(screen.queryByText(/You have 214 listings/)).toBeNull();
  clock.mockRestore();
});
