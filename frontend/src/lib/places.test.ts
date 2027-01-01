import { afterEach, beforeEach, expect, it } from "vitest";
import { placesToAssign } from "../features/inventory/cards/cardEditLogic";
import { buildDirectSaleRequest } from "../features/inventory/sale/saleApi";
import { feeText, howToPay, readSaleFee, taxThrough, type SaleInput } from "../features/inventory/sale/saleLogic";
import { byChannel, unbookedFees } from "../features/performance/breakdownLogic";
import { channelColor } from "../features/performance/channels/channelLogic";
import type { Sale } from "../features/performance/performanceApi";
import { MICHIGAN } from "../test/michiganTax";
import { setPlaces, type SellingPlace } from "./places";
import { setUsualFees } from "./usualFees";

const place = (id: number, name: string, more: Partial<SellingPlace> = {}): SellingPlace => ({
  id,
  channel: `place:${id}`,
  name,
  active: true,
  payment_method: "bank",
  collects_tax: false,
  fee: { percent: "0", fixed_cents: 0 },
  ...more,
});
const SITE = place(3, "TEST website", { payment_method: "account:9", fee: { percent: "3", fixed_cents: 30 } });
const SLABS = place(4, "TEST slabs", { collects_tax: true });
const GONE = place(5, "TEST old shop", { active: false });

beforeEach(() => {
  setPlaces([SITE, SLABS, GONE]);
  setUsualFees({ "place:3": SITE.fee, "place:4": SLABS.fee });
});
afterEach(() => {
  setPlaces(undefined);
  setUsualFees(undefined);
});

const input: SaleInput = {
  buyerName: "Mike",
  buyerState: "MI",
  cards: [{ cardId: 7, serial: "TEST-1", description: "TEST card", price: "100", consignment: null }] as never,
  shipping: "",
  tax: MICHIGAN,
};

it("fills in a place's fee, also when that is nothing, and always wants one", () => {
  expect(feeText("place:3", null, 10_600)).toBe("3.48");
  expect(feeText("place:4", null, 10_000)).toBe("0.00");
  expect(readSaleFee("place:4", "", 10_000).problem).toMatch(/Type the fee/);
});

it("asks no sales tax where the place collects it", () => {
  expect(taxThrough("place:3", MICHIGAN)).toBe(MICHIGAN);
  expect(taxThrough("place:4", MICHIGAN)?.percent).toBe(0);
  expect(taxThrough("place:4", null)).toBeNull();
});

it("sends the sale with its place and the account that pays into", () => {
  expect(buildDirectSaleRequest(input, "place:3", "2026-12-21", true, 348)).toMatchObject({
    place_id: 3,
    payment_method: "account:9",
    fee_cents: 348,
    reference: "TEST website sale to Mike",
  });
  expect(buildDirectSaleRequest(input, "paypal", "2026-12-21")).toMatchObject({ place_id: null });
  expect(howToPay("place:3")).toBe("Paid at TEST website.");
});

it("shows places by name beside the four, and one off the list only where it has sales", () => {
  const sold = (channel: string) =>
    ({
      channel,
      sold_date: "2026-12-01",
      price_cents: 1_000,
      net_cents: 900,
      cost_cents: 100,
      from_sheet: true,
    }) as Sale;
  const labels = (sales: Sale[]) => byChannel(sales).map((row) => row.label);
  expect(labels([])).toEqual(["eBay", "Whatnot", "In person", "TEST website", "TEST slabs"]);
  expect(labels([sold("place:5")])).toContain("TEST old shop");
  const fees = unbookedFees([sold("place:3"), sold("place:5")], []);
  expect(new Set(fees.map((row) => row.account_id)).size).toBe(2);
  expect(placesToAssign()).toEqual(["", "eBay", "Whatnot", "Card show inventory", "TEST website", "TEST slabs"]);
  expect(channelColor("TEST slabs")).toBe("var(--channel-place-2)");
  expect(channelColor("Trade")).toBe("var(--channel-other)");
});
