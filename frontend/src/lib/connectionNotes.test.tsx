import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectionNote, FileNote } from "./ConnectionNote";
import { setFeaturesOff } from "./features";
import { GO_EVENT } from "./goTo";
import { setPermissions } from "./whoIsIn";

/** What only works with a connection, or says how one is doing. */
const ASKS_A_SERVICE =
  /\b(loadEbayStatus|loadEbayHealth|useOutsideFigures|useOutsideNow|payoutsFromEbay|bankConnections|matchListings|loadOutsideFigures)\(|useLoad\((loadEbayStatus|loadEbayHealth)\)|<SaboSeller(Button)?\b|booksApi\.reconcile\(/;
const A_NOTE = /<(ConnectionNote|NotConnected|BrokenNote)\b/;

/** Each file that asks a service for something, and the file with the note the person sees there. */
const NOTE_FOR: Record<string, string> = {
  "features/home/HomeView.tsx": "features/home/OutsideImpressions.tsx",
  "features/home/useOutsideNow.ts": "features/home/OutsideImpressions.tsx",
  "features/performance/useOutsideFigures.ts": "features/performance/OutsideAnalytics.tsx",
  "features/performance/performanceApi.ts": "features/performance/OutsideAnalytics.tsx",
  "features/performance/OutsideAnalytics.tsx": "features/performance/OutsideAnalytics.tsx",
  // "Sell on eBay" on a card, in the table, after a purchase and from the inventory menu all open Sabo's assistant.
  "app/AppView.tsx": "features/inventory/saboSeller/EbaySetup.tsx",
  "features/inventory/InventoryView.tsx": "features/inventory/saboSeller/EbaySetup.tsx",
  "features/inventory/cards/CardTable.tsx": "features/inventory/saboSeller/EbaySetup.tsx",
  "features/inventory/cards/EbayListing.tsx": "features/inventory/saboSeller/EbaySetup.tsx",
  "features/inventory/saboSeller/SaboSeller.tsx": "features/inventory/saboSeller/EbaySetup.tsx",
  "features/sabo/SaboView.tsx": "features/sabo/SaboView.tsx",
  "features/sabo/SaboOverviewTab.tsx": "features/sabo/SaboView.tsx",
  "features/sabo/SaboOperationsTab.tsx": "features/sabo/SaboView.tsx",
  "features/sabo/EbayConnection.tsx": "features/sabo/SaboView.tsx",
  "features/sabo/MatchListings.tsx": "features/sabo/SaboView.tsx",
  "features/bookkeeping/screens/PayoutsScreen.tsx": "features/bookkeeping/screens/PayoutsScreen.tsx",
  "features/bookkeeping/screens/ReconcileScreen.tsx": "features/bookkeeping/screens/ReconcileScreen.tsx",
  "features/bookkeeping/screens/BankFeedCard.tsx": "features/bookkeeping/screens/BankFeedCard.tsx",
  // Bank accounts, and the same table on the bookkeeping dashboard, which links there.
  "features/bookkeeping/screens/moneyAccounts.ts": "features/bookkeeping/screens/BankFeedCard.tsx",
};
/** The Connections page itself, with its guides. */
const CONNECTS = ["EbaySteps.tsx", "BankSignInStep.tsx", "BankArriving.tsx", "BankCard.tsx"].map(
  (file) => `features/settings/${file}`,
);

const sources = import.meta.glob(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const read = (file: string) => sources[`/src/${file}`];

describe("Every area that needs a connection says when it isn't there (#440)", () => {
  it("has a note for each file that asks a service. A new one? Put a ConnectionNote at the top of its area", () => {
    const files = Object.keys(sources).map((path) => path.replace("/src/", ""));
    const asking = files.filter((file) => ASKS_A_SERVICE.test(read(file)) && !CONNECTS.includes(file));
    expect(asking.sort()).toEqual(Object.keys(NOTE_FOR).sort());
    for (const note of Object.values(NOTE_FOR)) expect(read(note), note).toMatch(A_NOTE);
  });
});

const answers = (answer: unknown) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(answer)));

describe("The note at the top of an area (#440)", () => {
  afterEach(() => {
    cleanup();
    setPermissions(undefined);
    setFeaturesOff(undefined);
    vi.restoreAllMocks();
  });
  const note = <ConnectionNote to="ebay" what="TEST orders come in." />;
  const ebay = (state: string, unfinished = false) => [{ key: "ebay", state, unfinished }];

  it.each([
    ["not_connected", false, "You're not connected to eBay yet.", "Connect eBay"],
    ["broken", false, "The connection to eBay needs you.", "See what to do"],
    ["connected", true, "One thing is left for eBay.", "Choose policies"],
  ])("when %s, it says so with the button that helps", async (state, unfinished, words, button) => {
    answers(ebay(state, unfinished));
    render(note);
    expect(await screen.findByRole("note")).toHaveTextContent(words);
    expect(screen.getByRole("button", { name: button })).toBeVisible();
  });

  it("is gone once it is connected", async () => {
    const asked = answers(ebay("connected"));
    render(note);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("doesn't ask someone to choose the policies who can't save them", async () => {
    setPermissions(["connect"]);
    const asked = answers(ebay("connected", true));
    render(note);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done));
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("asks before it hides a service nobody uses, and then hides it", async () => {
    answers(ebay("not_connected"));
    const page = render(note);
    fireEvent.click(await screen.findByRole("button", { name: "We don't use this" }));
    const asked = answers([{ key: "ebay", name: "eBay", on: false, still_open: [] }]);
    fireEvent.click(screen.getByRole("button", { name: "Hide eBay" }));
    await waitFor(() => expect(String(asked.mock.calls.at(-1)?.[0])).toContain("/api/business/features/ebay"));
    await waitFor(() => {
      page.rerender(<ConnectionNote to="ebay" what="TEST orders come in." />);
      expect(screen.queryByRole("note")).toBeNull();
    });
  });

  it("says that no file came in yet, and opens the card with where to get it", async () => {
    const went = vi.fn();
    window.addEventListener(GO_EVENT, (event) => went((event as CustomEvent).detail));
    answers([{ key: "paypal", newest: null }]);
    render(<FileNote from="paypal" />);
    expect(await screen.findByRole("note")).toHaveTextContent("No PayPal file yet.");
    fireEvent.click(screen.getByRole("button", { name: "Bring in a file" }));
    expect(went).toHaveBeenCalledWith({ screen: "settings", settings: "connections", connect: "paypal_file" });
  });
});
