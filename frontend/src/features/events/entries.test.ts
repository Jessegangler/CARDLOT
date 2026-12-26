import { afterEach, expect, it, vi } from "vitest";
import { setAccount } from "../../lib/account";
import { emptyBuy } from "../inventory/showMode/buyLogic";
import { emptyDrafts, isStarted, keepEntries, keptEntries, openedHere, thisDevice } from "./entries";

afterEach(() => {
  localStorage.clear();
  setAccount(undefined);
});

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

const waitingAs = (account: string, showId = 4) => {
  setAccount(account);
  return keptEntries(showId).waiting.map((entry) => entry.draft.id);
};

it("keeps one person's unsent entries from another person and another business (#443)", () => {
  const keepFor = (account: string) => {
    setAccount(account);
    const drafts = emptyDrafts();
    const waiting = [{ kind: "sale" as const, draft: drafts.sale, problem: "" }];
    keepEntries({ showId: 4, drafts, waiting, hideCosts: false });
    return drafts.sale.id;
  };
  // The same show number at two businesses, and two people at the first one.
  const [first, colleague, otherBusiness] = ["1.1", "1.2", "2.1"].map(keepFor);
  expect(waitingAs("1.1")).toEqual([first]);
  expect(waitingAs("1.2")).toEqual([colleague]);
  expect(waitingAs("2.1")).toEqual([otherBusiness]);
  expect(waitingAs("2.2")).toEqual([]);
});

it("gives what was kept before that to the first who opens the show, and to nobody else", () => {
  const drafts = emptyDrafts();
  const kept = { showId: 4, drafts, waiting: [{ kind: "sale", draft: drafts.sale, problem: "" }], hideCosts: false };
  localStorage.setItem("cardlot_show_entries_4", JSON.stringify(kept));
  expect(waitingAs(".1", 5)).toEqual([]);
  expect(waitingAs(".1")).toEqual([drafts.sale.id]);
  expect(waitingAs(".2")).toEqual([]);
  expect(waitingAs(".1")).toEqual([drafts.sale.id]);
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

it("says which entries would be gone after a reload", () => {
  const drafts = emptyDrafts();
  const buy = (id: string) => ({ kind: "buy" as const, draft: { ...emptyBuy(), id, total: "15" }, problem: "" });
  const before = { showId: 4, drafts, waiting: [buy("kept")], hideCosts: false };
  expect(keepEntries(before)).toEqual({ isKept: true, onlyHere: [] });
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  const typed = { ...drafts, sale: { ...drafts.sale, id: "typed", total: "5" } };
  const now = { ...before, drafts: typed, waiting: [buy("kept"), buy("new")] };
  expect(keepEntries(now)).toEqual({ isKept: false, onlyHere: ["new", "typed"] });
  // The server has the half typed one, but not the finished one.
  expect(keepEntries(now, ["new", "typed"]).onlyHere).toEqual(["new"]);
  expect(keptEntries(4)).toEqual(now);
  full.mockRestore();
  expect(keepEntries(now)).toEqual({ isKept: true, onlyHere: [] });
  expect(keptEntries(4)).toEqual(now);
});

it("doesn't count on the server's copy of a half typed entry while the device has an older one", () => {
  const typed = (total: string) => {
    const drafts = emptyDrafts();
    return {
      showId: 4,
      drafts: { ...drafts, sale: { ...drafts.sale, id: "typed", total } },
      waiting: [],
      hideCosts: false,
    };
  };
  keepEntries(typed("20"));
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  // A reload would open the 20 again, and save it over the server's 2055.
  expect(keepEntries(typed("2055"), ["typed"]).onlyHere).toEqual(["typed"]);
  expect(keepEntries(typed("20"), ["typed"]).onlyHere).toEqual([]);
  full.mockRestore();
  expect(keepEntries(typed("2055")).isKept).toBe(true);
});
