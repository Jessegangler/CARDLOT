import { afterEach, expect, it } from "vitest";
import { emptyBuy } from "../inventory/showMode/buyLogic";
import { emptyDrafts, isStarted, keepEntries, keptEntries, openedHere, thisDevice } from "./entries";

afterEach(() => localStorage.clear());

it("keeps what is typed for this show only", () => {
  const drafts = { ...emptyDrafts(), buy: { ...emptyBuy(), total: "15" } };
  const kept = {
    showId: 4,
    drafts,
    waiting: [{ kind: "buy" as const, draft: drafts.buy, problem: "" }],
    hideCosts: true,
  };
  keepEntries(kept);
  expect(keptEntries(4)).toEqual(kept);
  expect(keptEntries(5).waiting).toEqual([]);
  // The next show leaves what this one still has to send alone.
  keepEntries({ ...kept, showId: 5, drafts: emptyDrafts(), waiting: [] });
  expect(keptEntries(4)).toEqual(kept);
  localStorage.setItem("cardlot_show_entries_4", "{oops");
  expect(keptEntries(4).waiting).toEqual([]);
});

it("still finds what was kept before each show had its own place", () => {
  const drafts = emptyDrafts();
  const kept = { showId: 4, drafts, waiting: [{ kind: "sale", draft: drafts.sale, problem: "" }], hideCosts: false };
  localStorage.setItem("cardlot_show_entries", JSON.stringify(kept));
  expect(keptEntries(4)).toEqual(kept);
  expect(keptEntries(5).waiting).toEqual([]);
});

it("only calls something started once it would be missed", () => {
  const drafts = emptyDrafts();
  expect([isStarted("sale", drafts), isStarted("buy", drafts), isStarted("trade", drafts)]).toEqual([
    false,
    false,
    false,
  ]);
  expect(isStarted("sale", { ...drafts, sale: { ...drafts.sale, total: "5" } })).toBe(true);
  expect(isStarted("trade", { ...drafts, trade: { ...drafts.trade, vendor: "TEST V" } })).toBe(true);
  // The vendor stays after a buy, so alone it is nothing yet.
  expect(isStarted("buy", { ...drafts, buy: emptyBuy("TEST V") })).toBe(false);
});

it("leaves an entry it can't read on its own device", () => {
  const entry = { client_id: "c1", by: "", device_id: "d", device: "tablet" };
  expect(openedHere({ ...entry, kind: "sale", content: {} })).toBeNull();
  expect(openedHere({ ...entry, kind: "buy", content: { cards: [], total: "5" } })?.buy).toMatchObject({
    id: "c1",
    total: "5",
  });
});

it("knows this device again", () => {
  expect(thisDevice()).toEqual(thisDevice());
});
