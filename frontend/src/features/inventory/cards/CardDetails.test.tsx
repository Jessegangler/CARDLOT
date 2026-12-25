import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardDetails } from "./CardDetails";
import { BLANK_FACTS } from "./cardFacts";
import type { CardRecord } from "./cardEditLogic";
import { countPlayerCards, loadCard, saveCard } from "./cardsApi";
import { loadPhoto } from "../saboSeller/saboSellerApi";

vi.mock("./cardsApi", () => ({
  countPlayerCards: vi.fn(),
  loadCard: vi.fn(),
  saveCard: vi.fn(),
  markListedByHand: vi.fn(),
}));
vi.mock("../saboSeller/saboSellerApi", () => ({ loadPhoto: vi.fn() }));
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
  photos: [],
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

describe("the team in Card details (#484)", () => {
  beforeEach(() => {
    const teams = {
      Baseball: [{ team: "Detroit Tigers", nickname: "" }],
      Basketball: [{ team: "Detroit Pistons", nickname: "Pistons" }],
    };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(teams)));
    vi.mocked(countPlayerCards).mockResolvedValue(3);
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });
  const open = async (saved: Partial<CardRecord>) => {
    vi.mocked(loadCard).mockResolvedValue({ ...card, ...saved });
    render(<CardDetails cardId={7} onClose={vi.fn()} onSaved={vi.fn()} spotOf={() => null} />);
    fireEvent.click(await screen.findByText(/Edit/));
  };

  it("is off until a sport is picked, then offers only that sport's teams", async () => {
    await open({});
    expect(screen.getByLabelText(/^Team/)).toBeDisabled();
    screen.getByText("Choose a sport first.");
    fireEvent.change(screen.getByLabelText("Sport"), { target: { value: "Baseball" } });
    expect(screen.getByLabelText(/^Team/)).toBeEnabled();
    screen.getByText("Pick the team, or leave it blank.");
    await waitFor(() => expect(document.querySelector('option[value="Detroit Tigers"]')).not.toBeNull());
    expect(document.querySelector('option[value="Detroit Pistons"]')).toBeNull();
  });

  it("won't carry another sport's team over when the badge changes the sport, and saves the new one alone", async () => {
    await open({ sport: "Baseball", team: "Detroit Tigers" });
    fireEvent.click(screen.getByRole("button", { name: /^Sport: / }));
    fireEvent.click(screen.getByRole("button", { name: /Basketball/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't a Basketball team");
    expect(screen.getByText(/Lock and save/)).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Sport"), { target: { value: "Baseball" } });
    fireEvent.change(screen.getByLabelText(/^Team/), { target: { value: "TEST Owls" } });
    vi.mocked(saveCard).mockResolvedValue({ ...card, sport: "Baseball", team: "TEST Owls" });
    fireEvent.click(screen.getByText(/Lock and save/));
    await waitFor(() => expect(saveCard).toHaveBeenCalledWith(7, { team: "TEST Owls" }));
  });
});

describe("the graded and numbered answers in Card details (#483)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });
  const box = (label: string) => screen.getByText(label, { selector: ".lbl" }).parentElement;

  it("marks only what a card can't have, also after reopening", async () => {
    vi.mocked(loadCard).mockResolvedValue({ ...card, graded_answer: "No", numbered_answer: "No", card_number: "220" });
    render(<CardDetails cardId={7} onClose={vi.fn()} onSaved={vi.fn()} spotOf={() => null} />);
    await screen.findByText("CL-000007");
    for (const label of ["Graded by", "Grade", "Cert number", "Numbered"]) {
      expect(box(label)).toHaveTextContent("Not applicable");
    }
    expect(box("Card number")).toHaveTextContent("220");
    expect(box("Condition (not graded)")).toHaveTextContent("—");
  });

  it("won't save an answer that contradicts a saved detail, and closing saves nothing", async () => {
    vi.mocked(loadCard).mockResolvedValue({ ...card, print_run: "12/99" });
    render(<CardDetails cardId={7} onClose={vi.fn()} onSaved={vi.fn()} spotOf={() => null} />);
    fireEvent.click(await screen.findByText(/Edit/));
    fireEvent.change(screen.getByLabelText("Serial numbered?"), { target: { value: "No" } });
    expect(screen.getByRole("alert")).toHaveTextContent('"Numbered" is filled in');
    expect(screen.getByText(/Lock and save/)).toBeDisabled();
    expect(screen.getByLabelText("Numbered")).toHaveValue("12/99");
    fireEvent.click(screen.getByLabelText("Close"));
    expect(saveCard).not.toHaveBeenCalled();
  });
});

describe("the card's pictures in Card details", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows the sides that have one", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test", revokeObjectURL: () => undefined }));
    vi.mocked(loadCard).mockResolvedValue({ ...card, photos: ["front"] });
    vi.mocked(loadPhoto).mockResolvedValue(new Blob(["TEST"]));
    render(<CardDetails cardId={7} onClose={vi.fn()} onSaved={vi.fn()} spotOf={() => null} />);
    await screen.findByAltText("front of CL-000007");
    expect(screen.queryByAltText("back of CL-000007")).toBeNull();
    expect(loadPhoto).toHaveBeenCalledTimes(1);
  });

  it("asks for none when the card has none", async () => {
    vi.mocked(loadCard).mockResolvedValue(card);
    render(<CardDetails cardId={7} onClose={vi.fn()} onSaved={vi.fn()} spotOf={() => null} />);
    await screen.findByText(/Edit/);
    expect(loadPhoto).not.toHaveBeenCalled();
  });
});

describe("extra fields in Card details", () => {
  afterEach(cleanup);

  const shown = async (extra_fields?: Record<string, string>) => {
    vi.mocked(loadCard).mockResolvedValue({ ...card, extra_fields });
    const { container, unmount } = render(
      <CardDetails cardId={7} onClose={vi.fn()} onSaved={vi.fn()} spotOf={() => null} />,
    );
    await screen.findByText("CL-000007");
    const labels = [...container.querySelectorAll(".lbl")].map((label) => label.textContent);
    const html = container.innerHTML;
    unmount();
    return { labels, html };
  };

  it("shows each under its own name, and a card without them looks as before", async () => {
    const before = await shown();
    expect((await shown({})).html).toBe(before.html);
    const { labels, html } = await shown({ Mood: "sunny", "Bought from": "TEST Shop" });
    expect(labels).toEqual([...before.labels, "Mood", "Bought from"]);
    expect(html).toContain("TEST Shop");
  });
});
