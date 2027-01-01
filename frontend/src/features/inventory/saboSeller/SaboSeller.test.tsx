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

/** What the server would send to eBay for a card: made-up, and missing a front photo until one is added. */
function previewOf(cardId: number) {
  const card = cardId === CARD.id ? CARD : HOLD_CARD;
  return {
    title: card.description,
    title_was_cut: false,
    category_id: "261328",
    graded: false,
    grader: "",
    grade: "",
    cert_number: "",
    condition: "excellent",
    details: { Sport: "Hockey", "Player/Athlete": "Sam Testman" },
    photos,
    required: ["Sport"],
    required_known: true,
    missing: [
      ...(photos.includes("front") ? [] : ["Add a photo of the front first: eBay needs at least one."]),
      ...toFill.map((detail) => detail.says),
    ],
    to_fill: toFill,
  };
}

let status = { environment: "production", connected: true, ready_to_list: true };
let photos: string[] = [];
let frontOnAll = false;
let toFill: { field: string; label: string; says: string }[] = [];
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
      { ...NO_PRICE, card_id: 2, photos: frontOnAll ? ["front"] : [] },
      { ...ASKING, card_id: 1, photos },
    ];
    const checks = answers.filter((each) => body.card_ids.includes(each.card_id));
    return json({ sold_state: "not_used", listed_state: "not_used", error: "", checks });
  }
  if (path === "/api/sabo/listings") return listAnswer();
  if (path === "/api/sabo/choices") return listAnswer();
  if (path.endsWith("/listed-by-hand")) return json({ status: "listed" });
  if (path === "/api/inventory/cards/1" && method === "PUT") toFill = [];
  const preview = path.match(/^\/api\/sabo\/cards\/(\d+)\/listing-preview$/);
  if (preview) return json(previewOf(Number(preview[1])));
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
    frontOnAll = false;
    toFill = [];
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
    // The card's saved condition, from the preview, is the one sent.
    await within(row.getByRole("region")).findByText("Excellent");
    expect(row.getByRole("button", { name: "List it for $19.99" })).toBeDisabled();
    fireEvent.change(row.getByLabelText("Price for CL-000001"), { target: { value: "18.99" } });
    const photo = new File(["TEST"], "front.jpg", { type: "image/jpeg" });
    fireEvent.change(row.getByLabelText("front photo of CL-000001"), { target: { files: [photo] } });
    await waitFor(() => expect(row.getByRole("button", { name: "List it for $18.99" })).toBeEnabled());
    fireEvent.click(row.getByRole("button", { name: "List it for $18.99" }));
    expect(await row.findByText(/Listed on eBay for \$18\.99/)).toBeInTheDocument();
    const listed = sent.filter((each) => each.path === "/api/sabo/listings");
    expect(listed.map((each) => each.body)).toEqual([{ card_id: 1, price_cents: 1899, condition: "excellent" }]);
  });

  it("previews the listing as a buyer reads it, with what is missing on top", async () => {
    await checkCards();
    const listing = within(screen.getByRole("region", { name: "eBay listing of CL-000001" }));
    expect(await listing.findByText("Add a photo of the front first: eBay needs at least one.")).toBeInTheDocument();
    expect(listing.getByRole("heading", { name: CARD.description })).toBeInTheDocument();
    expect(listing.getByText("$19.99")).toBeInTheDocument();
    expect(listing.getByText("Excellent")).toBeInTheDocument();
    expect(listing.getByText("Sam Testman")).toBeInTheDocument();
    expect(listing.getByText(/usual eBay shipping policy/)).toBeInTheDocument();

    const photo = new File(["TEST"], "front.jpg", { type: "image/jpeg" });
    fireEvent.change(listing.getByLabelText("front photo of CL-000001"), { target: { files: [photo] } });
    expect(await listing.findByText(/Only a front photo/)).toBeInTheDocument();
    expect(listing.queryByText(/Add a photo of the front first/)).not.toBeInTheDocument();
    expect(sent.filter((each) => each.path === "/api/sabo/listings")).toEqual([]);
  });

  it("shows eBay's reason when it refuses, and keeps the button", async () => {
    photos = ["front"];
    listAnswer = () => json({ detail: "eBay refused: Sport is missing." }, 400);
    await checkCards();
    const row = within(rowOf("CL-000001"));
    fireEvent.click(row.getByRole("button", { name: "List it for $19.99" }));
    expect(await row.findByRole("alert")).toHaveTextContent("Sport is missing");
    expect(row.getByRole("button", { name: "List it for $19.99" })).toBeEnabled();
  });

  it("lists every ticked card with one click, and names the one eBay refused", async () => {
    frontOnAll = true;
    photos = ["front"];
    await checkCards();
    fireEvent.change(within(rowOf("CL-000002")).getByLabelText("Price for CL-000002"), { target: { value: "5" } });
    for (const serial of ["CL-000001", "CL-000002"]) {
      fireEvent.click(screen.getByLabelText(`List ${serial} together with others`));
    }
    listAnswer = () => {
      const { card_id } = sent[sent.length - 1].body as { card_id: number };
      return card_id === 2
        ? json({ detail: "TEST eBay says no" }, 400)
        : json({ listing_id: "1", url: "https://ebay.test/itm/1", price_cents: 1999, is_test: false }, 201);
    };
    fireEvent.click(screen.getByRole("button", { name: "List the 2 ticked cards" }));
    expect(await screen.findByText("CL-000002: TEST eBay says no")).toBeTruthy();
    expect(screen.getByText("1 card is listed.")).toBeTruthy();
    expect(within(rowOf("CL-000001")).getByText(/Listed on eBay/)).toBeTruthy();
    expect(sent.filter((each) => each.path === "/api/sabo/listings")).toHaveLength(2);
  });

  it("puts ticked cards up as a lot, or to pick from with a price each", async () => {
    await openSabo();
    fireEvent.click(screen.getByRole("button", { name: "Sell several cards in one listing" }));
    const form = within(screen.getByRole("region", { name: "Several cards in one listing" }));
    const button = form.getByRole("button", { name: /^List these/ }) as HTMLButtonElement;
    for (const box of form.getAllByRole("checkbox", { name: /CL-/ })) fireEvent.click(box);
    fireEvent.change(form.getByLabelText("Title of the listing"), { target: { value: "2 TEST cards" } });
    expect(button.disabled).toBe(true);
    fireEvent.change(form.getByLabelText("How do you want to sell them?"), { target: { value: "choices" } });
    fireEvent.change(form.getByLabelText("Price of CL-000001 in the listing"), { target: { value: "5" } });
    expect(form.getByText("Each card needs a price of $0.99 or more.")).toBeTruthy();
    fireEvent.change(form.getByLabelText("Price of CL-000002 in the listing"), { target: { value: "7.50" } });
    fireEvent.click(button);
    await waitFor(() => expect(sent[sent.length - 1].path).toBe("/api/sabo/choices"));
    expect(sent[sent.length - 1].body).toEqual({
      cards: [
        { card_id: 2, price_cents: 750 },
        { card_id: 1, price_cents: 500 },
      ],
      title: "2 TEST cards",
      condition: "near_mint_or_better",
    });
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

  it("takes a missing detail right there, and saves it on the card (#228)", async () => {
    toFill = [{ field: "team", label: "Team", says: 'eBay needs "Team"' }];
    await checkCards();
    const row = within(rowOf("CL-000001"));
    fireEvent.change(await row.findByLabelText("Team"), { target: { value: "TEST Team" } });
    fireEvent.click(row.getByRole("button", { name: "Save on the card" }));
    await waitFor(() => expect(row.queryByLabelText("Team")).toBeNull());
    expect(sent).toContainEqual({ method: "PUT", path: "/api/inventory/cards/1", body: { team: "TEST Team" } });
  });

  it("lists by hand in the same box when eBay isn't connected (#228)", async () => {
    status = { environment: "", connected: false, ready_to_list: false };
    await checkCards();
    const byHand = within(await screen.findByRole("region", { name: "List CL-000001 on eBay's own site" }));
    expect(byHand.getByText(/Custom label \(SKU\): CL-000001/)).toHaveTextContent("Price: $19.99");
    fireEvent.change(byHand.getByRole("textbox"), { target: { value: "https://www.ebay.com/itm/123456789012" } });
    fireEvent.click(byHand.getByRole("button", { name: "It's listed" }));
    expect(await screen.findByText(/Listed on eBay for \$19\.99/)).toBeInTheDocument();
    expect(sent.at(-1)).toMatchObject({ path: "/api/sabo/cards/1/listed-by-hand", body: { price_cents: 1999 } });
  });

  it("still opens without eBay, and says what is missing", async () => {
    status = { environment: "", connected: false, ready_to_list: false };
    await checkCards();
    expect(screen.getByText(/I can list cards once eBay is connected/)).toBeInTheDocument();
    expect(screen.getAllByText("Connect eBay first.")).toHaveLength(2);
  });
});
