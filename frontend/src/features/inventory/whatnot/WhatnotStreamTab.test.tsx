import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WhatnotStreamTab } from "./WhatnotStreamTab";

const row = (id: number) => ({
  card: {
    id,
    serial: `CL-00000${id}`,
    description: `TEST card ${id}`,
    cost_cents: 500,
    times_shown: 0,
    status: "hold",
  },
  listed_cents: 1000 * id,
  mark: null as string | null,
  mark_cents: null as number | null,
  mark_bundle: null,
  marked_at: null as string | null,
  pile_cards: null,
});
let show: ReturnType<typeof newShow>;
const newShow = () => ({
  ...{ id: 7, name: "TEST show", show_date: "2026-12-22", status: "open", giveaway_cards: 25, giveaways_given: 0 },
  cards: [row(1), row(2), row(3)],
});
let calls: { path: string; body: Record<string, unknown> }[] = [];
const inventoryChanged = vi.fn();

/** Keeps marks and the giveaway count like the server does. */
async function fakeServer(path: string, init?: RequestInit): Promise<Response> {
  if (path.includes("low-value")) return new Response(JSON.stringify({ cards: 0 }));
  if (!init?.body) return new Response(JSON.stringify([show]));
  const body = JSON.parse(String(init.body));
  calls.push({ path, body });
  const cardId = Number(path.match(/cards\/(\d+)\/mark/)?.[1]);
  const cards = show.cards.map((each) =>
    each.card.id === cardId
      ? { ...each, mark: body.mark, mark_cents: body.sold_cents, marked_at: body.mark && `2026-12-22T20:0${cardId}` }
      : each,
  );
  show = { ...show, cards, giveaways_given: show.giveaways_given + (body.change ?? 0) };
  return new Response(JSON.stringify(show));
}

beforeEach(async () => {
  show = newShow();
  calls = [];
  inventoryChanged.mockClear();
  vi.stubGlobal("fetch", vi.fn(fakeServer));
  render(<WhatnotStreamTab v={{ cardsAdded: 0, role: "approver", canPost: true, inventoryChanged }} />);
  await upNow("TEST card 1");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const upNow = (title: string) => screen.findByRole("heading", { name: title });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const sellFor = (price: string) => {
  fireEvent.change(screen.getByLabelText(/price/i), { target: { value: price } });
  press("Sold");
};

it("moves on after each mark, saves it at once, and can go back", async () => {
  sellFor("25");
  await upNow("TEST card 2");
  expect(calls[0]).toEqual({
    path: "/api/whatnot/shows/7/cards/1/mark",
    body: { mark: "sold", sold_cents: 2500, with_card_id: null },
  });
  press("No bids");
  await upNow("TEST card 3");
  press(/Go back to CL-000002/);
  await upNow("TEST card 2");
  expect(calls.at(-1)?.body.mark).toBeNull();
});

it("sells two together for one price", async () => {
  fireEvent.click(screen.getByRole("checkbox"));
  sellFor("30");
  await waitFor(() => expect(calls[0]?.body).toEqual({ mark: "sold", sold_cents: 3000, with_card_id: 2 }));
});

it("counts giveaways down, and fills the count in at the end", async () => {
  press(/Gave one away/);
  expect(await screen.findByText("24")).toBeTruthy();
  press("End the stream");
  press(/Gave one away/);
  expect(await screen.findByText("23")).toBeTruthy();
  expect((screen.getByLabelText("Low-value cards given away") as HTMLInputElement).value).toBe("2");
  expect(screen.getByText(/3 cards never came up/)).toBeTruthy();
  press("Save results");
  await waitFor(() => expect(inventoryChanged).toHaveBeenCalled());
  expect(calls.at(-1)).toMatchObject({
    path: "/api/whatnot/shows/7/results",
    body: { giveaway_cards: 2, post_now: true },
  });
});

it("moves a card up to be shown now", async () => {
  press("Show CL-000003 now");
  await waitFor(() => expect(calls[0]).toEqual({ path: "/api/whatnot/shows/7/order", body: { card_ids: [3, 1, 2] } }));
});
