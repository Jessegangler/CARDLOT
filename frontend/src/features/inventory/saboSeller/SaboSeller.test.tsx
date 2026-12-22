import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardRow } from "../cards/cardsApi";
import { SaboSeller, SaboSellerButton } from "./SaboSeller";

const CARD = {
  id: 1,
  serial: "CL-000001",
  description: "2025 TEST Chrome - Sam Testman #1",
  status: "hold",
  cost_cents: 500,
  group_count: 1,
  lot: "",
  purchase_date: null,
  listed_price_cents: null,
  listed_date: null,
  sport: "Hockey",
  assigned_to: "eBay",
  location: "",
  times_shown: 0,
};
const HOLD_CARD = { ...CARD, id: 2, serial: "CL-000002", description: "2024 TEST Prizm - Joe Testman #2" };
const NO_PRICE = {
  sold: null,
  listed: null,
  seen_sold_price_cents: null,
  basis: "none",
  own_sale: null,
  reason: "I have no sale to go by. What do you want to ask for it?",
  listed_search_url: "https://ebay.test/now",
  market_cents: null,
  paid_percent_less: null,
  sell: false,
  suggested_price_cents: null,
  title_too_vague: false,
  sold_search_url: "https://ebay.test/sold",
  photos: [],
};
const ASKING = {
  ...NO_PRICE,
  own_sale: { price_cents: 2000, where: "on Whatnot", sold_on: "2026-12-01", title: "TEST" },
  basis: "own_sale",
  market_cents: 2000,
  paid_percent_less: 75,
  sell: true,
  suggested_price_cents: 1999,
};

let status = { environment: "production", connected: true, ready_to_list: true };
let photos: string[] = [];
let listAnswer: () => Response;
let cardQueries: URLSearchParams[] = [];
let sent: { method: string; path: string; body: unknown }[] = [];

const json = (body: unknown, code = 200, headers = {}) => new Response(JSON.stringify(body), { status: code, headers });

async function fakeServer(path: string, init: RequestInit = {}): Promise<Response> {
  const method = init.method ?? "GET";
  const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
  if (method !== "GET") sent.push({ method, path, body });
  if (path.endsWith("/filter-choices")) return json({ sports: [], lots: [], assigned_to: [""], locations: [] });
  if (path.startsWith("/api/inventory/cards?")) {
    cardQueries.push(new URL(path, "http://test").searchParams);
    return json([HOLD_CARD, CARD], 200, { "X-Total-Count": "2" });
  }
  if (path === "/api/sabo/ebay") return json(status);
  if (path === "/api/sabo/price-checks") {
    const answers = [
      { ...NO_PRICE, card_id: 2 },
      { ...ASKING, card_id: 1, photos },
    ];
    const checks = answers.filter((each) => body.card_ids.includes(each.card_id));
    return json({ sold_state: "not_used", listed_state: "not_used", error: "", checks });
  }
  if (path === "/api/sabo/listings") return listAnswer();
  if (path.includes("/photos/") && method === "PUT") photos = ["front"];
  return json({});
}

async function openSabo() {
  render(<SaboSellerButton />);
  fireEvent.click(screen.getByRole("button", { name: /sabo/i }));
  await screen.findByText(CARD.description);
}

async function checkCards() {
  await openSabo();
  fireEvent.click(screen.getByRole("button", { name: "Check these 2 cards" }));
  await screen.findByText(/Sell it!/);
}

const rowOf = (serial: string) => screen.getByText(serial).closest("li") as HTMLElement;

describe("Sabo's eBay seller assistant", () => {
  beforeEach(() => {
    status = { environment: "production", connected: true, ready_to_list: true };
    photos = [];
    cardQueries = [];
    sent = [];
    listAnswer = () =>
      json({ listing_id: "1", url: "https://ebay.test/itm/1", price_cents: 1899, is_test: false }, 201);
    vi.stubGlobal("fetch", vi.fn(fakeServer));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test", revokeObjectURL: () => undefined }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opened on one card from its page, checks it at once with no picking (#228)", async () => {
    render(<SaboSeller only={[CARD as unknown as CardRow]} onClose={() => undefined} />);
    expect(await screen.findByText(/Sell it!/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Search cards" })).not.toBeInTheDocument();
    expect(cardQueries).toHaveLength(0);
    expect(screen.queryByText(HOLD_CARD.description)).not.toBeInTheDocument();
  });

  it("opens on the cards on Hold that are assigned to eBay", async () => {
    await openSabo();
    expect(cardQueries[0].get("assigned_to")).toBe("eBay");
    expect(cardQueries[0].getAll("status")).toEqual(["hold"]);
    expect(screen.getByRole("button", { name: "Assigned to: eBay" })).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it("puts the card to sell on top, going only by our own sales, never eBay's prices (#265)", async () => {
    await checkCards();
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("CL-000001");
    expect(screen.getByText("Sell it! We sold it for $20.00 on Whatnot and we paid 75% less.")).toBeInTheDocument();
    expect(screen.getByText(/I don't use eBay's prices/)).toBeInTheDocument();
    expect(screen.getByLabelText("Price for CL-000001")).toHaveValue("19.99");
  });

  it("lists with one click once there is a front photo, at the price in the box", async () => {
    await checkCards();
    const row = within(rowOf("CL-000001"));
    expect(row.getByRole("button", { name: "List on eBay" })).toBeDisabled();
    fireEvent.change(row.getByLabelText("Price for CL-000001"), { target: { value: "18.99" } });
    const photo = new File(["TEST"], "front.jpg", { type: "image/jpeg" });
    fireEvent.change(row.getByLabelText("front photo of CL-000001"), { target: { files: [photo] } });
    await waitFor(() => expect(row.getByRole("button", { name: "List on eBay" })).toBeEnabled());
    fireEvent.click(row.getByRole("button", { name: "List on eBay" }));
    expect(await row.findByText(/Listed on eBay for \$18\.99/)).toBeInTheDocument();
    const listed = sent.filter((each) => each.path === "/api/sabo/listings");
    expect(listed.map((each) => each.body)).toEqual([
      { card_id: 1, price_cents: 1899, condition: "near_mint_or_better" },
    ]);
  });

  it("shows eBay's reason when it refuses, and keeps the button", async () => {
    photos = ["front"];
    listAnswer = () => json({ detail: "eBay refused: Sport is missing." }, 400);
    await checkCards();
    const row = within(rowOf("CL-000001"));
    fireEvent.click(row.getByRole("button", { name: "List on eBay" }));
    expect(await row.findByRole("alert")).toHaveTextContent("Sport is missing");
    expect(row.getByRole("button", { name: "List on eBay" })).toBeEnabled();
  });

  it("takes a sold price typed in by hand", async () => {
    await checkCards();
    const row = within(rowOf("CL-000002"));
    fireEvent.change(row.getByLabelText("Sold price of CL-000002"), { target: { value: "12.50" } });
    fireEvent.click(row.getByRole("button", { name: "Use" }));
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: "PUT",
        path: "/api/sabo/cards/2/seen-sold",
        body: { price_cents: 1250 },
      }),
    );
  });

  it("still opens without eBay, and says what is missing", async () => {
    status = { environment: "", connected: false, ready_to_list: false };
    await checkCards();
    expect(screen.getByText(/its keys aren't on the server/)).toBeInTheDocument();
    expect(screen.getAllByText("Connect eBay first.")).toHaveLength(2);
  });
});
