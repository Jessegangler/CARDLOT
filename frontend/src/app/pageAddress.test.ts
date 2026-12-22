import { expect, test } from "vitest";
import { addressOf, pageAt, type PageState } from "./pageAddress";

const HOME: PageState = {
  screen: "home",
  tab: "dash",
  perfPage: "overview",
  bk: { tab: "home" },
  ops: { tab: "miles" },
  sabo: { tab: "home" },
  nTab: "inbox",
};

test.each([
  "#/",
  "#/calendar",
  "#/performance/goals",
  "#/inventory/db",
  "#/bookkeeping/payouts/12",
  "#/bookkeeping/reports/profit-and-loss",
  "#/ops/history",
  "#/sabo/sell",
  "#/notifs/history",
  "#/settings/backups",
])("%s opens a page whose address is the same", (address) => {
  expect(addressOf({ ...HOME, ...pageAt(address, HOME) })).toBe(address);
});

test("an address nobody knows opens Home, and an unknown page its screen's first one", () => {
  expect(pageAt("", HOME)).toEqual({ screen: "home" });
  expect(pageAt("#/nowhere/at/all", HOME)).toEqual({ screen: "home" });
  expect(pageAt("#/inventory/%E0%A4%A", HOME)).toEqual({ screen: "inventory", tab: "dash" });
  expect(pageAt("#/bookkeeping/nothing/5", HOME)).toEqual({ screen: "bookkeeping", bk: { tab: "home" } });
});

test("no address before the app is open", () => {
  expect(addressOf({ ...HOME, screen: "login" })).toBeNull();
});
