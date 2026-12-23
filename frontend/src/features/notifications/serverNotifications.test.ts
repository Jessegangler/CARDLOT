import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLogic } from "../../app/appLogic.js";

const LINE = {
  id: 5,
  created_at: new Date().toISOString().replace("Z", ""), // as SQLite sends it: UTC without saying so
  title: "New bank transaction: -$6.00",
  body: "TEST SHOP",
  screen: "reconcile",
  account_id: 7,
  read: false,
};

describe("Server notifications", () => {
  let onServer: (Omit<typeof LINE, "account_id"> & { account_id: number | null; kind?: string })[];
  let saved: unknown[];
  // The app's state is still untyped JavaScript.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let logic: any;

  beforeEach(async () => {
    vi.useFakeTimers({ now: Date.now() });
    onServer = [];
    saved = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init: RequestInit) => {
        if (path === "/api/notifications/read") saved.push(JSON.parse(String(init.body)));
        else if (path !== "/api/notifications") return new Response("{}", { status: 404 });
        return new Response(JSON.stringify(onServer));
      }),
    );
    logic = new AppLogic(() => {});
    logic.startServerNotifications();
    await vi.advanceTimersByTimeAsync(0);
  });
  afterEach(() => {
    logic.stopServerNotifications();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("pops up a new bank line and opens Reconcile on its account", async () => {
    onServer = [LINE];
    await vi.advanceTimersByTimeAsync(60_000);

    const v = logic.renderVals();
    expect(v.toast).toBe(LINE.title);
    expect(v.notifTop[0].title).toBe(LINE.title);
    expect(v.notifGroups[0].label).toBe("Today");

    v.notifTop[0].open();
    expect(logic.state.screen).toBe("bookkeeping");
    expect(logic.state.bk).toEqual({ tab: "reconcile", focus: 7 });
    expect(saved).toEqual([{ notification_ids: [5], read: true }]);
  });

  it("opens Backups in Settings from a failed backup", async () => {
    onServer = [{ ...LINE, title: "The backup of the books failed", screen: "backups", account_id: null }];
    await vi.advanceTimersByTimeAsync(60_000);

    const [shown] = logic.renderVals().notifTop;
    expect(shown.linkLabel).toBe("Open Backups");
    shown.open();
    expect(logic.renderVals().isSettings).toBe(true);
    expect(logic.renderVals().settingsTab).toBe("backups");
  });

  it.each([
    ["inventory", "Open Inventory", { screen: "inventory", tab: "db", cardsSearch: null }],
    ["inventory:listed_too_long", "Open Inventory", { cardsSearch: { only: { watch: "listed_too_long" } } }],
    ["sabo:sell", "Open Sabo", { screen: "sabo", sabo: { tab: "sell" } }],
    ["sabo", "Open Sabo", { screen: "sabo" }],
    ["payouts", "Open Payouts", { screen: "bookkeeping", bk: { tab: "payouts", focus: null } }],
  ])("opens the right page from Sabo's news about %s", async (screen, label, state) => {
    const title = "Sabo: 2 payouts have been a draft for more than 3 days";
    onServer = [{ ...LINE, title, screen, account_id: null, kind: "sabo_bookkeeping" }];
    await vi.advanceTimersByTimeAsync(60_000);

    const [shown] = logic.renderVals().notifTop;
    expect(shown.linkLabel).toBe(label);
    shown.open();
    expect(logic.state).toMatchObject(state);
    if (screen === "sabo") expect(logic.state.sabo.tab).toBe("home");
  });

  it("does not pop up the ones that were already there at sign-in", async () => {
    onServer = [LINE];
    logic.startServerNotifications();
    await vi.advanceTimersByTimeAsync(0);
    expect(logic.state.notifs[0].title).toBe(LINE.title);
    expect(logic.state.toast).toBe("");
  });

  it("drops them at sign-out", async () => {
    onServer = [LINE];
    await vi.advanceTimersByTimeAsync(60_000);
    logic.stopServerNotifications();
    expect(logic.state.notifs.some((n: { serverId?: number }) => n.serverId)).toBe(false);
  });
});
