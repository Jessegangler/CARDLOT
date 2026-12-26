import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaboView, type SaboTab } from "./SaboView";

const CARD = {
  id: 1,
  serial: "CL-000001",
  description: "2025 TEST Chrome - Sam Testman #1",
  status: "hold",
  cost_cents: 500,
  group_count: 1,
  location: "Test box",
};

/** The server: `held` cards on Hold, `drafts` payouts to review, and no eBay. */
function server(held: object[], drafts: object[]) {
  return vi.fn((input: RequestInfo | URL) => {
    const path = String(input);
    const reply = (body: unknown, headers = {}) => Promise.resolve(new Response(JSON.stringify(body), { headers }));
    if (path.startsWith("/api/inventory/cards?")) return reply(held, { "X-Total-Count": String(held.length) });
    if (path === "/api/bookkeeping/payouts?status=draft") return reply(drafts);
    if (path === "/api/sabo/still-live") return reply([]);
    if (path === "/api/sabo/ebay-auto-end")
      return reply({ on: false, changed_at: null, changed_by: "", can_change: false });
    if (path === "/api/sabo/sat-too-long") return reply([]);
    return Promise.resolve(new Response(JSON.stringify({ detail: "Not in this test." }), { status: 404 }));
  });
}

const openSaboTab = vi.fn();
const openBooks = vi.fn();
const goOps = vi.fn();
const show = (saboTab: SaboTab) => render(<SaboView v={{ saboTab, openSaboTab, openBooks, goOps }} />);

describe("SaboView", () => {
  beforeEach(() => vi.stubGlobal("fetch", server([CARD], [{ id: 1 }, { id: 2 }])));
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("counts what CARDLOT has, and opens it", async () => {
    show("home");
    expect(await screen.findByText("card on Hold")).toBeInTheDocument();
    expect((await screen.findByText("payouts to review")).parentElement).toHaveTextContent("2 payouts to review");
    fireEvent.click(screen.getByRole("button", { name: "Open payouts" }));
    expect(openBooks).toHaveBeenCalledWith("payouts");
    fireEvent.click(screen.getByRole("button", { name: "Check prices" }));
    expect(openSaboTab).toHaveBeenCalledWith("sell");
  });

  it("puts our own cards on Hold on the run sheet", async () => {
    show("ops");
    const row = (await screen.findByText(/Sam Testman/)).closest("tr")!;
    expect(within(row).getByText("$5.00")).toBeInTheDocument();
    expect(within(row).getByText("Test box")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open the mileage log" }));
    expect(goOps).toHaveBeenCalledWith("miles");
  });

  it("shows no cards when there are none", async () => {
    vi.stubGlobal("fetch", server([], []));
    show("ops");
    expect(await screen.findByText("No cards on Hold.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("uses the real eBay assistant to sell, as part of the page", async () => {
    show("sell");
    expect(await screen.findByText(/Sam Testman/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  });

  it("says what to ask for a card at a show, and the lowest to take", async () => {
    const held = server([CARD], []);
    const sale = { price_cents: 4000, where: "on Whatnot", sold_on: "2026-11-03", title: "TEST" };
    const price = { card_id: 1, own_sale: sale, asking_cents: 3999, lowest_cents: 625 };
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string) =>
        input === "/api/sabo/table-prices" ? Promise.resolve(new Response(JSON.stringify([price]))) : held(input),
      ),
    );
    show("ops");
    const row = (await screen.findByText(/Sam Testman/)).closest("tr")!;
    expect(await within(row).findByText("$39.99")).toBeInTheDocument();
    expect(row).toHaveTextContent("$6.25");
    expect(row).toHaveTextContent("$40.00 on Whatnot on Nov 3, 2026");
  });

  it.each([
    ["deals", /auctions ending soon will show here/],
    ["wn", /Listing cards on Whatnot/],
  ] as const)("says what the %s tab is waiting for", (tab, what) => {
    show(tab);
    expect(screen.getAllByRole("note")[0]).toHaveTextContent(what);
  });
});
