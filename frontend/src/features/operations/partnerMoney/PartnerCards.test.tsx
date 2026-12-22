import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PartnerMoneyModal } from "./PartnerMoneyModal";

describe("putting a partner's own cards in", () => {
  let sent: { path: string; body: Record<string, unknown> }[] = [];
  const savePartnerMoney = vi.fn();
  beforeEach(() => {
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
    render(<PartnerMoneyModal v={{ role, savePartnerMoney }} />);
    type(/What they put in/, "cards");
    type(/How the value was set/, "TEST sold prices");
    type(/What Lucas paid/, "5");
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
      how_valued: "TEST sold prices. Lucas paid $5.00 for them.",
      post_now: posted,
      cards: [{ description: "TEST card", price_cents: 2500, group_count: 1 }],
    });
  });
});
