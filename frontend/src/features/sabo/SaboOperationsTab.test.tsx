import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setFeaturesOff } from "../../lib/features";
import type { EbayHealth } from "./ebayHealthApi";
import { SaboOperationsTab } from "./SaboOperationsTab";

const WORKING: EbayHealth = {
  connected: true,
  last_checked_at: "2026-12-20T15:00:00Z",
  payouts_checked_at: null,
  problem: null,
  sign_in_helps: false,
  at_risk: [],
};
const FAILING: EbayHealth = {
  ...WORKING,
  problem: { kind: "sign_in", since: "2026-12-20T15:00:00Z", title: "TEST eBay stopped", body: "TEST sign in again" },
  sign_in_helps: true,
  at_risk: [{ card_id: 1, serial: "TEST-1", description: "TEST listed card", link: "https://www.ebay.com/", say: "" }],
};
let health = WORKING;

beforeEach(() => {
  setFeaturesOff(["ebay"]);
  vi.stubGlobal("fetch", async (url: string) => {
    const answers: Record<string, unknown> = {
      "/api/sabo/ebay-health": health,
      "/api/sabo/still-live": [],
      "/api/inventory/cards": [],
    };
    const answer = answers[url.split("?")[0]];
    return new Response(JSON.stringify(answer ?? {}), {
      status: answer ? 200 : 404,
      headers: { "Content-Type": "application/json" },
    });
  });
});
afterEach(() => {
  cleanup();
  setFeaturesOff([]);
  vi.unstubAllGlobals();
});

const show = () => render(<SaboOperationsTab openOperations={() => undefined} refreshTodos={() => undefined} />);

it("keeps a failing eBay connection in sight while a card is listed, also with eBay turned off", async () => {
  health = FAILING;
  show();
  expect(await screen.findByRole("region", { name: "Still live on eBay" })).toBeInTheDocument();
  expect(await screen.findByText(/TEST listed card/)).toBeInTheDocument();
});

it("shows nothing about eBay once it is turned off and works", async () => {
  health = WORKING;
  show();
  await screen.findByText("No cards on Hold.");
  expect(screen.queryByRole("region", { name: "Still live on eBay" })).toBeNull();
});
