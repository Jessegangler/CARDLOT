import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setOwners, setSignedInId } from "../../../lib/owners";
import { OUR_OWNERS } from "../../../test/setup";
import { ExpenseModal } from "../expense/ExpenseModal";
import { PartnerMoneyModal } from "./PartnerMoneyModal";

describe("putting a partner's own cards in", () => {
  let sent: { path: string; body: Record<string, unknown> }[] = [];
  const savePartnerMoney = vi.fn();
  beforeEach(() => {
    setSignedInId(2); // Lucas: a form starts with who is signed in
    sent = [];
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (init.method !== "POST") return new Response("[]");
      sent.push({ path, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ entry: { id: 1, status: "draft" }, cards: [{ id: 9 }], warnings: [] }));
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const type = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it.each([
    ["partner", false],
    ["approver", true],
  ])("saved by a %s, posted at once: %s", async (role, posted) => {
    render(<PartnerMoneyModal v={{ role, canPost: role === "approver", savePartnerMoney }} />);
    type(/What they put in/, "cards");
    type(/How they know the price/, "TEST receipt");
    type("Card 1 title", "TEST card");
    type("Card 1 player", "TEST player");
    type("Card 1 price", "25");
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled(); // no sport yet
    type("Card 1 sport", "Baseball");
    fireEvent.click(save);
    await waitFor(() =>
      expect(savePartnerMoney).toHaveBeenLastCalledWith("1 card put in", "Lucas", "$25.00", posted, ""),
    );
    expect(sent[0].path).toBe("/api/bookkeeping/events/contribution-cards");
    expect(sent[0].body).toMatchObject({
      partner: "lucas",
      how_valued: "What Lucas paid: TEST receipt",
      post_now: posted,
      cards: [{ description: "TEST card", price_cents: 2500, group_count: 1 }],
    });
  });
});

describe("cash from several partners", () => {
  const ROW = {
    entry_id: 7,
    entry_date: "2026-12-20",
    status: "posted",
    partner: "lucas",
    contribution_type: "cash_on_hand",
    value_cents: 15000,
    how_valued: "TEST show",
  };
  let sent: { path: string; method: string; body: Record<string, unknown> }[] = [];
  const savePartnerMoney = vi.fn();
  beforeEach(() => {
    sent = [];
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (!init.method || init.method === "GET") return new Response(JSON.stringify([ROW]));
      sent.push({ path, method: init.method, body: JSON.parse(String(init.body)) });
      return new Response("[]");
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("is saved together, each their own amount", async () => {
    render(<PartnerMoneyModal v={{ role: "approver", canPost: true, savePartnerMoney }} />);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    type("Jesse put in", "200");
    type("Jaren put in", "$1,50x");
    expect(save).toBeDisabled(); // can't be read
    type("Jaren put in", "150.50");
    fireEvent.click(save);
    await waitFor(() => expect(savePartnerMoney).toHaveBeenCalledWith("Cash put in", "Jesse, Jaren", "$350.50", true));
    expect(sent[0].body).toMatchObject({ amounts: { jesse: 20000, jaren: 15050 }, how_valued: "Cash", post_now: true });
  });

  it("can be changed later", async () => {
    render(<PartnerMoneyModal v={{ role: "approver", canPost: true, savePartnerMoney }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Change Lucas's $150.00" }));
    type("How much", "175");
    fireEvent.click(screen.getByRole("button", { name: "Save the changes" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: "PUT", path: "/api/bookkeeping/events/contributions/7" });
    expect(sent[0].body).toMatchObject({ partner: "lucas", value_cents: 17500, entry_date: "2026-12-20" });
  });
});

describe("a business with one owner", () => {
  afterEach(cleanup);

  it("never reads the word partner, and doesn't pick who paid", () => {
    setOwners([{ ...OUR_OWNERS[0], key: "ann", name: "Ann" }]);
    const money = render(<PartnerMoneyModal v={{ canPost: true }} />);
    for (const tab of screen.getAllByRole("tab")) {
      fireEvent.click(tab);
      expect(money.container.textContent).not.toMatch(/partner/i);
    }
    cleanup();

    const expense = render(<ExpenseModal v={{ canPost: true }} />);
    fireEvent.change(screen.getByLabelText(/Paid with/), { target: { value: "partner_personal" } });
    expect(expense.container.textContent).not.toMatch(/partner/i);
    expect(screen.queryByLabelText(/Which/)).toBeNull();
  });
});
