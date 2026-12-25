import { describe, expect, it } from "vitest";
import type { FeedLine } from "../../api";
import { looksLikePayout, matchShortfall, openingTab, searchLines, spentAndReceived } from "./reconcileView";

function line(patch: Partial<FeedLine>): FeedLine {
  return {
    id: 1,
    account_id: 1,
    account_name: "Test Bank",
    line_date: "2026-12-16",
    description: "ULINE TEST",
    amount_cents: -2500,
    balance_cents: null,
    status: "unmatched",
    matched_entry_ids: [],
    suggestion: null,
    note: "",
    flag: "",
    ...patch,
  };
}

describe("reconcile view", () => {
  it("opens Match when an entry was found, Create otherwise", () => {
    const found = { kind: "entry", label: "TEST", entry_ids: [4], rule_id: null, account_id: null };
    const rule = { kind: "rule", label: "5300", entry_ids: [], rule_id: 1, account_id: 9 };
    expect(openingTab(line({ suggestion: found }))).toBe("match");
    expect(openingTab(line({ suggestion: rule }))).toBe("create");
    expect(openingTab(line({}))).toBe("create");
  });

  it("searches description, note and amount", () => {
    const lines = [line({ id: 1 }), line({ id: 2, description: "EBAY PAYOUT", amount_cents: 4103, note: "Ask Lucas" })];
    expect(searchLines(lines, "uline").map((l) => l.id)).toEqual([1]);
    expect(searchLines(lines, "25.00").map((l) => l.id)).toEqual([1]);
    expect(searchLines(lines, "lucas").map((l) => l.id)).toEqual([2]);
    expect(searchLines(lines, "  ").map((l) => l.id)).toEqual([1, 2]);
  });

  it("puts money out under Spent and money in under Received", () => {
    expect(spentAndReceived(-2500)).toEqual({ spent: 2500, received: null });
    expect(spentAndReceived(4103)).toEqual({ spent: null, received: 4103 });
  });

  it("works out how far the picked entries are from the line", () => {
    const candidates = [
      { entry_id: 1, entry_date: "2026-12-15", reference: "A", amount_cents: -1000 },
      { entry_id: 2, entry_date: "2026-12-15", reference: "B", amount_cents: -1500 },
    ];
    expect(matchShortfall(line({}), candidates, [1])).toBe(-1500);
    expect(matchShortfall(line({}), candidates, [1, 2])).toBe(0);
  });

  it("offers Sabo's payout upload on eBay and Whatnot deposits only", () => {
    expect(looksLikePayout(line({ description: "EBAY COM PAYMENTS", amount_cents: 4103 }))).toBe(true);
    expect(looksLikePayout(line({ description: "Whatnot payout", amount_cents: 900 }))).toBe(true);
    expect(looksLikePayout(line({ description: "EBAY O*22-15029", amount_cents: -7055 }))).toBe(false);
    expect(looksLikePayout(line({ description: "ULINE", amount_cents: 100 }))).toBe(false);
  });
});
