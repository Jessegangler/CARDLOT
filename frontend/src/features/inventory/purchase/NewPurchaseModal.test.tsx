import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewPurchaseModal } from "./NewPurchaseModal";

const READING = {
  player: "Sam Testman",
  sport: "Hockey",
  year: "2025",
  manufacturer: "Topps",
  set_name: "Chrome",
  card_number: "88",
  insert_name: "",
  variation: "",
  team: "",
  print_run: "",
  is_rookie: false,
  is_autographed: false,
  is_relic: false,
  grader: "",
  grade: "",
  cert_number: "",
  unsure: ["card_number"],
};
let scanAnswer: () => Response;
let loseAnswer = false;
let calls: { path: string; init?: RequestInit }[];

async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  calls.push({ path, init });
  if (path === "/api/inventory/card-scans") return scanAnswer();
  if (path === "/api/bookkeeping/events/purchase") {
    if (loseAnswer) {
      loseAnswer = false;
      throw new TypeError("Failed to fetch");
    }
    return new Response(JSON.stringify({ entry: { id: 1 }, cards: [{ id: 9, serial: "CL-000009" }], warnings: [] }));
  }
  return new Response("{}");
}

function scanTwoSides() {
  const files = ["1-front.jpg", "2-back.jpg"].map((name) => new File([name], name, { type: "image/jpeg" }));
  fireEvent.change(screen.getByLabelText("Card pictures"), { target: { files } });
}

describe("scanning a card on New purchase", () => {
  const savePurchase = vi.fn();
  beforeEach(() => {
    calls = [];
    scanAnswer = () => new Response(JSON.stringify(READING));
    vi.stubGlobal("fetch", vi.fn(fakeServer));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:TEST", revokeObjectURL: () => {} }));
    render(<NewPurchaseModal v={{ role: "approver", canPost: true, closePurchase: vi.fn(), savePurchase }} />);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    savePurchase.mockClear();
  });

  it("fills the card in, asks for the price, then saves the card and its pictures", async () => {
    scanTwoSides();
    await screen.findByText("Filled in from the picture. Check the yellow boxes.");
    expect(screen.getByLabelText("Card 1 player")).toHaveValue("Sam Testman");
    expect(screen.getByText("Still needs: price")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save purchase" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Card 1 price"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Card total on the receipt *"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Vendor *"), { target: { value: "TEST show" } });
    fireEvent.click(screen.getByRole("button", { name: "Save purchase" }));
    await waitFor(() => expect(savePurchase).toHaveBeenCalledWith(1, "$5.00", [], "", []));

    const purchase = calls.find(({ path }) => path.endsWith("/purchase"));
    expect(JSON.parse(String(purchase?.init?.body)).cards).toMatchObject([
      { description: "2025 Topps Chrome - Sam Testman #88", sport: "Hockey", card_number: "88", price_cents: 500 },
    ]);
    const saved = calls.filter(({ init }) => init?.method === "PUT").map(({ path }) => path);
    expect(saved).toEqual(["/api/sabo/cards/9/photos/front", "/api/sabo/cards/9/photos/back"]);
  });

  it("sends the same id when saving again after a lost answer (#524)", async () => {
    scanTwoSides();
    await screen.findByText("Filled in from the picture. Check the yellow boxes.");
    fireEvent.change(screen.getByLabelText("Card 1 price"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Card total on the receipt *"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Vendor *"), { target: { value: "TEST show" } });
    loseAnswer = true;
    fireEvent.click(screen.getByRole("button", { name: "Save purchase" }));
    await screen.findByText(/Could not reach the server/);
    fireEvent.click(screen.getByRole("button", { name: "Save purchase" }));
    await waitFor(() => expect(savePurchase).toHaveBeenCalled());

    const sent = calls.filter(({ path }) => path.endsWith("/purchase"));
    const [first, second] = sent.map(({ init }) => JSON.parse(String(init?.body)).client_id);
    expect(first).toHaveLength(32);
    expect(second).toBe(first);
  });

  it("keeps the picture and says why when the scan can't be read", async () => {
    scanAnswer = () => new Response(JSON.stringify({ detail: "Too blurry. Take the photo again." }), { status: 400 });
    scanTwoSides();
    expect(await screen.findByText("Too blurry. Take the photo again.")).toHaveAttribute("role", "alert");
    expect(screen.getByAltText("Card 1 front")).toBeInTheDocument();
  });

  it("takes dropped photos, and asks for the boxes when nothing can read them", async () => {
    scanAnswer = () => new Response("null");
    const files = [new File(["TEST"], "IMG_1.HEIC")];
    fireEvent.drop(screen.getByRole("button", { name: /Scan card/ }), { dataTransfer: { files } });
    expect(await screen.findByText("Picture added. Fill in the boxes.")).toBeInTheDocument();
    fireEvent.error(screen.getByAltText("Card 1 front"));
    expect(screen.getByText("✓ IMG_1.HEIC")).toBeInTheDocument();
  });
});
