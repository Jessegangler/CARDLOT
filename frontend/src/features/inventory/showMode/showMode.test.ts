import { afterEach, describe, expect, it } from "vitest";
import { browserShow, forgetBrowserShow, newClientId, taxInsideCents } from "./showModeLogic";

afterEach(() => localStorage.clear());

describe("show mode", () => {
  it("finds the Michigan tax inside a price like the server", () => {
    expect([1000, 6000, 2000, 1, 0].map(taxInsideCents)).toEqual([57, 340, 113, 0, 0]);
  });

  it("makes ids that differ", () => {
    expect(newClientId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newClientId()).not.toBe(newClientId());
  });
});

describe("a show an older CARDLOT kept in the browser", () => {
  const old = {
    name: "TEST show",
    date: "2026-12-27",
    startCashCents: 50000,
    sales: [{ cardId: 7, serial: "CL-000007", description: "TEST", priceCents: 2000, taxCents: 120, payment: "venmo" }],
    buys: [{ description: "TEST new", priceCents: 3000, entryId: 91 }],
  };

  it("is sent whole, with the same ids each time until it is saved", () => {
    localStorage.setItem("cardlot_open_show", JSON.stringify(old));
    const show = browserShow();
    expect(show).toMatchObject({ name: "TEST show", show_date: "2026-12-27", start_cash_cents: 50000 });
    expect(show?.sales).toMatchObject([{ payment_method: "venmo", cards: [{ card_id: 7, price_cents: 2000 }] }]);
    expect(show?.buys).toMatchObject([{ entry_id: 91, price_cents: 3000, vendor: "", card_id: null }]);
    expect(browserShow()).toEqual(show);
    forgetBrowserShow();
    expect(browserShow()).toBeNull();
  });

  it("is no show when the storage holds junk", () => {
    localStorage.setItem("cardlot_open_show", "{oops");
    expect(browserShow()).toBeNull();
  });
});
