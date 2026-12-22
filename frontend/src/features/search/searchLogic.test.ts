import { describe, expect, it } from "vitest";
import { matchingPages, opensSearch, rowsInOrder, shownGroups, type Found, type SearchAnswer } from "./searchLogic";

const found = (kind: Found["kind"], title: string): Found => ({
  kind,
  title,
  detail: "",
  card_id: kind === "card" || kind === "sale" ? 1 : null,
  entry_id: kind === "entry" || kind === "receipt" ? 2 : null,
  payout_id: kind === "payout" ? 3 : null,
});

describe("pages", () => {
  it("finds a page by any words of its name, once each, best first", () => {
    expect(matchingPages("month").map((page) => page.title)).toEqual(["Month-end close"]);
    expect(matchingPages("chart of").map((page) => page.title)).toEqual(["Chart of accounts"]);
    expect(matchingPages("mileage")[0].link).toEqual({ screen: "ops", ops: "miles" });
    expect(matchingPages("backups")[0].link).toEqual({ screen: "settings", settings: "backups" });
    expect(matchingPages("   ")).toEqual([]);
  });
});

describe("the list", () => {
  const answer: SearchAnswer = {
    query: "cl-000412",
    groups: [
      { kind: "sale", total: 1, results: [found("sale", "TEST sold")] },
      { kind: "card", total: 38, results: [found("card", "TEST card")] },
    ],
  };

  it("puts Cards first for an exact serial, with See all when there are more", () => {
    const groups = shownGroups("CL-000412", answer, []);
    expect(groups.map((group) => group.key)).toEqual(["card", "sale"]);
    expect(groups[0].rows[1]).toEqual({ kind: "all-cards", total: 38 });
    expect(rowsInOrder(groups)).toHaveLength(3);
  });

  it("keeps the server's order otherwise, with pages on top, and shows no empty groups", () => {
    const groups = shownGroups("test", answer, matchingPages("payouts"));
    expect(groups.map((group) => group.key)).toEqual(["page", "sale", "card"]);
    expect(shownGroups("nothing", { query: "nothing", groups: [] }, [])).toEqual([]);
  });
});

describe("opening the bar", () => {
  const key = (k: string, target: unknown = null, ctrlKey = false, metaKey = false) =>
    opensSearch({ key: k, ctrlKey, metaKey, target: target as EventTarget });

  it("opens on Ctrl+K or Cmd+K anywhere, and on / unless typing in a box", () => {
    expect(key("k", { tagName: "INPUT" }, true)).toBe(true);
    expect(key("K", null, false, true)).toBe(true);
    expect(key("/", { tagName: "DIV" })).toBe(true);
    expect(key("/", { tagName: "TEXTAREA" })).toBe(false);
    expect(key("k")).toBe(false);
  });
});
