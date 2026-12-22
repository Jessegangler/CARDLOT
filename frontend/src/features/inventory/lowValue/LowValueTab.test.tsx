import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LowValueTab } from "./LowValueTab";
import type { LowValueCards } from "./lowValueApi";
import { alreadyInBooksWarning, averageCost, costOf, parseCards, takeOutNote } from "./lowValueLogic";

const POOL: LowValueCards = {
  cards: 1000,
  cost_cents: 5000,
  books: { inventory_account_cents: 9000, cards_cost_cents: 2000, difference_cents: 2000 },
  moves: [
    {
      id: 3,
      kind: "added",
      move_date: "2026-12-01",
      cards: 1000,
      cost_cents: 5000,
      note: "TEST collection",
      show_id: null,
      binder_serial: null,
      binder_description: null,
      entry_status: null,
    },
  ],
};

describe("low-value sums", () => {
  it("takes cards out at the average cost, and the last ones take the rest", () => {
    expect(costOf({ cards: 3, cost_cents: 100 }, 1)).toBe(33);
    expect(costOf({ cards: 3, cost_cents: 100 }, 3)).toBe(100);
    expect(averageCost(POOL)).toBe("5.0¢");
    expect(averageCost({ cards: 0, cost_cents: 0 })).toBe("—");
  });

  it("reads a typed count, and refuses anything else", () => {
    expect([parseCards("10,000"), parseCards("0"), parseCards("a few"), parseCards("")]).toEqual([
      10000,
      null,
      null,
      null,
    ]);
    expect(takeOutNote(POOL, 1001)).toEqual({ ok: false, text: "Only 1,000 are left." });
  });

  it("warns when the books have no room for a cost said to be in them", () => {
    expect(alreadyInBooksWarning(POOL.books, 2000)).toBe("");
    expect(alreadyInBooksWarning(POOL.books, 2001)).toContain("$20.00");
    expect(alreadyInBooksWarning({ ...POOL.books, difference_cents: -500 }, 100)).toContain("$0.00");
  });
});

describe("low-value cards tab", () => {
  let sent: { path: string; method: string; body: unknown }[] = [];
  const inventoryChanged = vi.fn();
  beforeEach(() => {
    sent = [];
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (init.method === "GET") return new Response(JSON.stringify(POOL));
      sent.push({ path, method: init.method!, body: init.body ? JSON.parse(String(init.body)) : null });
      return new Response(JSON.stringify({ ...POOL.moves[0], binder_serial: "CL-000009" }));
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const open = async (role = "approver") => {
    render(<LowValueTab v={{ role, inventoryChanged }} />);
    await screen.findByText("1,000");
  };
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("asks whether the cost is in the books before it adds cards", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Add cards" }));
    type(/How many cards/, "10,000");
    type(/Total cost/, "500");
    const save = screen.getByRole("button", { name: "Add the cards" });
    expect(save).toBeDisabled();
    type(/in the books already/, "in_books");
    expect(screen.getByText(/month end will not match/)).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ cards: 10000, cost_cents: 50000, payment: null });
  });

  it("makes a binder, and shows its cost first", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Make a binder to sell" }));
    type(/Cards in it/, "200");
    expect(screen.getByText("Their cost: $10.00")).toBeInTheDocument();
    type(/Name/, "TEST binder");
    fireEvent.click(screen.getByRole("button", { name: "Make the binder" }));
    await waitFor(() => expect(inventoryChanged).toHaveBeenCalledWith("CL-000009 is in the inventory, ready to sell."));
    expect(sent[0].body).toMatchObject({ cards: 200, description: "TEST binder" });
  });

  it("leaves a partner's giveaway as a draft", async () => {
    await open("partner");
    fireEvent.click(screen.getByRole("button", { name: "Give some away" }));
    type(/Cards given away/, "25");
    fireEvent.click(screen.getByRole("button", { name: "Save the giveaway" }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ cards: 25, post_now: false }));
  });

  it("says what to do first while it is empty", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ...POOL, cards: 0, cost_cents: 0, moves: [] })));
    render(<LowValueTab v={{ role: "approver", inventoryChanged }} />);
    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add cards" }));
    expect(screen.queryByText(/Nothing here yet/)).toBeNull();
    expect(screen.getByLabelText(/How many cards/)).toBeInTheDocument();
  });

  it("asks before it undoes a change", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Undo Added: TEST collection" }));
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Yes, undo" }));
    await waitFor(() =>
      expect(sent).toEqual([{ path: "/api/inventory/low-value/moves/3", method: "DELETE", body: null }]),
    );
  });
});
