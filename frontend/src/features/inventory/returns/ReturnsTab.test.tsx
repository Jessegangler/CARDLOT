import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildRefundPreview, taxShareCents, writeOffCostCents, type RefundInput } from "./refundLogic";
import type { SaleRecord } from "./returnsApi";
import { ReturnsTab } from "./ReturnsTab";

const SALE: SaleRecord = {
  id: 7,
  channel: "direct",
  sale_date: "2026-01-05",
  reference: "Direct sale to TEST buyer",
  order_number: "",
  payment_method: "paypal",
  shipping_cents: 500,
  shipping_refunded_cents: 0,
  tax_cents: 240,
  shipping_taxed: false,
  can_refund: true,
  has_fees: true,
  items: [
    {
      id: 70,
      card_id: 1,
      serial: "CL-000001",
      description: "TEST card",
      price_cents: 4000,
      refunded_cents: 0,
      cost_cents: 1500,
      owner_share_cents: 0,
      outcome: "sold",
      waiting: false,
    },
  ],
  pile_items: [],
};
const EBAY_SALE: SaleRecord = {
  ...SALE,
  id: 8,
  channel: "ebay",
  reference: "",
  order_number: "TEST-ORDER-1",
  payment_method: "ebay",
  tax_cents: 0,
  can_refund: false,
  has_fees: false,
  items: [{ ...SALE.items[0], id: 80, serial: "CL-000002", waiting: true }],
};
const INPUT: RefundInput = {
  refundCase: "coming_back",
  amounts: { 70: "40" },
  pile: {},
  shipping: "5",
  feeReturned: "",
  disputeFee: "",
};

describe("refund preview", () => {
  it("gives back price, shipping and tax, as the server books it", () => {
    const preview = buildRefundPreview(SALE, INPUT);
    expect(preview.buyerGetsCents).toBe(4740);
    expect(preview.lines.map((line) => [line.account, line.debitCents - line.creditCents])).toEqual([
      ["4000 Sale of Goods", 4000],
      ["4110 eBay Shipping Income", 500],
      ["2230 Sales Tax", 240],
      ["PayPal", -4740],
    ]);
  });

  it("takes a refund on someone else's card from its owner and our fee, not from our sales", () => {
    const sale: SaleRecord = { ...SALE, items: [{ ...SALE.items[0], cost_cents: 0, owner_share_cents: 3200 }] };
    const booked = (refundCase: RefundInput["refundCase"]) =>
      buildRefundPreview(sale, { ...INPUT, refundCase, shipping: "" })
        .lines.map((line) => [line.account, line.debitCents - line.creditCents])
        .filter(([account]) => account !== "PayPal" && account !== "2230 Sales Tax");
    const givenBack = [
      ["2240 Owed to Consignors", 3200],
      ["4010 Consignment Fees Earned", 800],
    ];
    expect(booked("coming_back")).toEqual(givenBack);
    expect(booked("not_coming_back")).toEqual([
      ...givenBack,
      ["5000 Cost of Goods Sold", 3200],
      ["2240 Owed to Consignors", -3200],
    ]);
  });

  it("puts the cost back when the sale is cancelled", () => {
    const preview = buildRefundPreview(SALE, { ...INPUT, refundCase: "cancelled", amounts: {}, shipping: "" });
    expect(preview.buyerGetsCents).toBe(4740);
    expect(preview.lines.slice(-2).map((line) => line.debitCents - line.creditCents)).toEqual([1500, -1500]);
  });

  it("refuses too much, nothing, and what is not money", () => {
    const problems = (change: Partial<RefundInput>) => buildRefundPreview(SALE, { ...INPUT, ...change }).problems;
    expect(problems({ amounts: { 70: "40.01" } })[0]).toContain("more than what is left");
    expect(problems({ shipping: "5.01" })[0]).toContain("shipping");
    expect(problems({ amounts: {}, shipping: "" })).toEqual(["Enter what was refunded."]);
    expect(problems({ amounts: { 70: "forty" } })[0]).toContain("not a dollar amount");
  });

  it("has nothing to cancel once every card came back", () => {
    const back: SaleRecord = { ...SALE, items: [{ ...SALE.items[0], outcome: "returned", refunded_cents: 4000 }] };
    expect(buildRefundPreview(back, { ...INPUT, refundCase: "cancelled" }).canSave).toBe(false);
  });

  it("says a card refunded in part stays sold", () => {
    expect(buildRefundPreview(SALE, { ...INPUT, amounts: { 70: "10" } }).notes).toEqual([
      "CL-000001 is refunded in part, so it stays sold.",
    ]);
  });

  it("gives back the tax on the shipping where the state taxes that", () => {
    const sale = { ...SALE, tax_cents: 326, shipping_taxed: true }; // 7.25% of $45.00
    expect(buildRefundPreview(sale, INPUT).taxCents).toBe(326);
    expect(buildRefundPreview(sale, { ...INPUT, shipping: "" }).taxCents).toBe(290);
  });

  it("rounds the tax as the server does: the leftover cent goes to the bigger part", () => {
    expect([9, 18, 27, 4000].map((cents) => taxShareCents(SALE, cents))).toEqual([0, 1, 1, 240]);
    expect(taxShareCents(SALE, 2001)).toBe(121);
  });

  const MIXED: SaleRecord = {
    ...SALE,
    pile_items: [
      {
        id: 9,
        description: "TEST commons",
        count: 5,
        price_cents: 1000,
        refunded_cents: 0,
        cost_cents: 52,
        owner_share_cents: 0,
        returned: 0,
      },
    ],
    tax_cents: 300,
  };

  it("still owes the owner for the cards from a pile that don't come back, until they do", () => {
    const pile = { ...MIXED.pile_items[0], cost_cents: 0, owner_share_cents: 800 };
    const booked = (item: typeof pile, amount: string, back: string) =>
      buildRefundPreview(
        { ...SALE, items: [], pile_items: [item], tax_cents: 0 },
        { ...INPUT, amounts: {}, pile: { 9: { amount, back } }, shipping: "" },
      ).lines.map((line) => [line.account, line.debitCents - line.creditCents]);
    expect(booked(pile, "10", "2")).toEqual([
      ["2240 Owed to Consignors", 800],
      ["4010 Consignment Fees Earned", 200],
      ["5000 Cost of Goods Sold", 480],
      ["2240 Owed to Consignors", -480],
      ["PayPal", -1000],
    ]);
    expect(booked({ ...pile, refunded_cents: 1000, returned: 2 }, "", "3")).toEqual([
      ["2240 Owed to Consignors", 480],
      ["5000 Cost of Goods Sold", -480],
    ]);
  });

  it("leaves the tax on low-value cards of the same sale", () => {
    expect(buildRefundPreview(MIXED, { ...INPUT, shipping: "" }).taxCents).toBe(240);
  });

  it("puts low-value cards back at what they left with", () => {
    const back = (pile: RefundInput["pile"]) =>
      buildRefundPreview(MIXED, { ...INPUT, amounts: {}, shipping: "", pile });
    const preview = back({ 9: { amount: "4", back: "2" } });
    expect(preview.pileRefunds).toEqual([{ pile_item_id: 9, amount_cents: 400, cards_back: 2 }]);
    expect(preview.buyerGetsCents).toBe(424);
    expect(preview.lines.slice(-2).map((line) => line.debitCents - line.creditCents)).toEqual([20, -20]);
    expect(back({ 9: { amount: "", back: "3" } }).canSave).toBe(true);
    expect(back({ 9: { amount: "", back: "6" } }).problems[0]).toContain("Only 5");
    expect(back({ 9: { amount: "11", back: "" } }).problems[0]).toContain("more than what is left");
  });

  it("takes one card's share of a group's cost", () => {
    expect(writeOffCostCents({ cost_cents: 1000, group_count: 3 })).toBe(333);
  });
});

describe("returns tab", () => {
  let sent: { path: string; body: unknown }[] = [];
  const inventoryChanged = vi.fn();
  const card = {
    id: 5,
    serial: "CL-000005",
    description: "TEST stock",
    status: "hold",
    cost_cents: 900,
    group_count: 1,
  };
  beforeEach(() => {
    sent = [];
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (init.method === "POST") {
        sent.push({ path, body: JSON.parse(String(init.body)) });
        return new Response("null");
      }
      if (path.endsWith("not-received")) return new Response(JSON.stringify({ requests: [], problem: "" }));
      if (path.includes("lost-cards")) return new Response("[]");
      if (path.includes("by-serial")) return new Response(JSON.stringify(card));
      return new Response(JSON.stringify(path.includes("waiting=true") ? [EBAY_SALE] : [SALE]));
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const open = async (role = "approver") => {
    render(<ReturnsTab v={{ role, canPost: role === "approver", inventoryChanged }} />);
    await screen.findByText("Direct sale to TEST buyer");
  };

  it("sends a refund with the whole price filled in", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Refund or cancel" }));
    fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: "not_coming_back" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the refund" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].path).toBe("/api/bookkeeping/events/sales/7/refund");
    expect(sent[0].body).toMatchObject({
      refunds: [{ sale_item_id: 70, amount_cents: 4000 }],
      card_coming_back: false,
      post_now: true,
    });
  });

  it("will not date a refund before the sale", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Refund or cancel" }));
    fireEvent.change(screen.getByLabelText(/Date of the refund/), { target: { value: "2026-01-04" } });
    expect(screen.getByRole("button", { name: "Save the refund" })).toBeDisabled();
  });

  it("asks before it puts a waiting card back, and leaves a partner's entry as a draft", async () => {
    await open("partner");
    const waiting = within(screen.getByRole("region", { name: "Waiting to come back" }));
    fireEvent.click(await waiting.findByRole("button", { name: "Card is back" }));
    expect(sent).toEqual([]);
    fireEvent.click(waiting.getByRole("button", { name: "Yes, it's back" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].path).toBe("/api/bookkeeping/events/sale-items/80/return-received");
    expect(sent[0].body).toMatchObject({ condition_ok: true, post_now: false });
  });

  it("writes off a card only with a reason", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Write off a lost or damaged card" }));
    fireEvent.change(screen.getByLabelText(/Serial/), { target: { value: "cl-000005" } });
    fireEvent.click(screen.getByRole("button", { name: "Find card" }));
    await screen.findByText("TEST stock");
    expect(screen.getByRole("button", { name: "Write it off" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "TEST damage" } });
    fireEvent.click(screen.getByRole("button", { name: "Write it off" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ card_id: 5, reason: "TEST damage" }));
  });
});
