import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WhatnotShowModal } from "./WhatnotShowModal";

const PLAN = {
  name: "TEST stream",
  show_date: "2026-12-30",
  giveaway_cards: 0,
  cards: [{ card_id: 1, listed: "20", serial: "CL-000001", description: "TEST card", gone: "" }],
  version: 3,
  updated_at: "2026-12-22T19:00:00+00:00",
  updated_by: "TEST partner",
};

let serverPlan: typeof PLAN | null = null;
let putStatus = 200;
let puts: { body: Record<string, unknown> }[] = [];

beforeEach(() => {
  localStorage.clear();
  serverPlan = null;
  putStatus = 200;
  puts = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/whatnot/plan")) {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        puts.push({ body });
        if (putStatus !== 200)
          return new Response(JSON.stringify({ detail: "Someone else changed the plan." }), { status: putStatus });
        serverPlan = {
          ...PLAN,
          ...body,
          show_date: body.show_date,
          cards: PLAN.cards,
          version: (body.version ?? 0) + 1,
        };
        return new Response(JSON.stringify(serverPlan));
      }
      return new Response(JSON.stringify(serverPlan));
    }
    if (path.includes("low-value")) return new Response(JSON.stringify({ cards: 0, cost_cents: 0, moves: [] }));
    return new Response("[]", { headers: { "X-Total-Count": "0" } });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const v = () => ({ closeWhatnot: vi.fn(), openInventory: vi.fn(), inventoryChanged: vi.fn() });

describe("the Whatnot plan, shared on the server (#262)", () => {
  it("opens the plan a partner saved on another computer", async () => {
    serverPlan = { ...PLAN };
    render(<WhatnotShowModal v={v()} />);
    expect(await screen.findByDisplayValue("TEST stream")).toBeInTheDocument();
    expect(screen.getByLabelText("CL-000001 listed price")).toHaveValue("20");
  });

  it("brings a plan kept in this browser over once, then forgets it here", async () => {
    localStorage.setItem(
      "cardlot_whatnot_show",
      JSON.stringify({ name: "TEST old", date: "2026-12-30", giveawayCards: 0, cards: [] }),
    );
    render(<WhatnotShowModal v={v()} />);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].body).toMatchObject({ name: "TEST old", version: null });
    expect(localStorage.getItem("cardlot_whatnot_show")).toBeNull();
  });

  it("says so when someone else saved first, and saves nothing over it", async () => {
    serverPlan = { ...PLAN };
    putStatus = 409;
    render(<WhatnotShowModal v={v()} />);
    const name = await screen.findByDisplayValue("TEST stream");
    fireEvent.change(name, { target: { value: "TEST stream renamed" } });
    expect(await screen.findByRole("button", { name: "Load the latest" }, { timeout: 3000 })).toBeInTheDocument();
    expect(puts[0].body.version).toBe(3);
    expect(screen.getByRole("button", { name: "Save the show" })).toBeDisabled();
  });

  it("marks a picked card that was sold since", async () => {
    serverPlan = { ...PLAN, cards: [{ ...PLAN.cards[0], gone: "sold" }] };
    render(<WhatnotShowModal v={v()} />);
    expect(await screen.findByText(/Sold since it was picked/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save the show" })).toBeDisabled();
  });
});
