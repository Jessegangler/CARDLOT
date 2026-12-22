import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardDetails } from "./CardDetails";
import { BLANK_FACTS } from "./cardFacts";
import type { CardRecord } from "./cardEditLogic";
import { countPlayerCards, loadCard, saveCard } from "./cardsApi";

vi.mock("./cardsApi", () => ({ countPlayerCards: vi.fn(), loadCard: vi.fn(), saveCard: vi.fn() }));
vi.mock("./cardMotion", () => ({ growFrom: vi.fn(), flyBack: vi.fn() }));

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
};

async function openAndPickBasketball(onSaved = vi.fn()) {
  render(<CardDetails cardId={7} onClose={vi.fn()} onSaved={onSaved} spotOf={() => null} />);
  fireEvent.click(await screen.findByText(/Edit/));
  fireEvent.change(screen.getByLabelText("Sport"), { target: { value: "Basketball" } });
}

describe("picking a sport in Card details", () => {
  beforeEach(() => {
    vi.mocked(loadCard).mockResolvedValue(card);
    vi.mocked(countPlayerCards).mockResolvedValue(3);
    vi.mocked(saveCard).mockResolvedValue({ ...card, sport: "Basketball" });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("saves it for all of the player's cards and reloads the table", async () => {
    const onSaved = vi.fn();
    await openAndPickBasketball(onSaved);
    await screen.findByText('3 cards have "Sam Testman" in the title.');
    fireEvent.click(screen.getByText(/Lock and save/));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(saveCard).toHaveBeenCalledWith(7, { sport: "Basketball", sport_for_player: "Sam Testman" });
  });

  it("changes only this card when the player's name is cleared", async () => {
    await openAndPickBasketball();
    fireEvent.change(screen.getByLabelText(/Player \(all/), { target: { value: "" } });
    screen.getByText("Only this card will change.");
    fireEvent.click(screen.getByText(/Lock and save/));
    await waitFor(() => expect(saveCard).toHaveBeenCalledWith(7, { sport: "Basketball" }));
  });

  it("says so when the save fails, and stays open for editing", async () => {
    vi.mocked(saveCard).mockRejectedValue(new Error("offline"));
    await openAndPickBasketball();
    fireEvent.click(screen.getByText(/Lock and save/));
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong");
    screen.getByText(/Lock and save/);
  });

  it("closes the sport list on a click elsewhere, and keeps the edit open", async () => {
    await openAndPickBasketball();
    fireEvent.click(screen.getByRole("button", { name: /^Sport: / }));
    const choice = screen.getByRole("button", { name: /No sport/ });
    fireEvent.mouseDown(choice);
    expect(choice).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText("CL-000007"));
    expect(choice).not.toBeInTheDocument();
    screen.getByText(/Lock and save/);
  });
});
