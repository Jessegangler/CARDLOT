import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardTable } from "./CardTable";

const card = (id: number, status = "hold") => ({
  id,
  serial: `CL-00000${id}`,
  description: `TEST card ${id}`,
  status,
  cost_cents: 500,
  group_count: 1,
  lot: "",
  purchase_date: null,
  listed_price_cents: 1000,
  listed_date: null,
  sport: "",
  assigned_to: "",
  location: "",
  times_shown: 0,
});
const CARDS = [card(1), card(2), card(3), card(4, "listed"), { ...card(5), print_run: "12/99" }];
const TEAMS = {
  Baseball: [
    { team: "Atlanta Braves", nickname: "Braves" },
    { team: "Detroit Tigers", nickname: "" },
  ],
  Basketball: [{ team: "Detroit Pistons", nickname: "Pistons" }],
};

let sent: { path: string; body: unknown }[] = [];
const onImported = vi.fn();
let refuse: string | null = null;
let listed: object[] = CARDS;

describe("changing many cards at once (#147)", () => {
  beforeEach(async () => {
    sent = [];
    refuse = null;
    listed = CARDS;
    vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
      if (init.method === "PATCH" || init.method === "POST") {
        sent.push({ path, body: JSON.parse(String(init.body)) });
        if (refuse) return new Response(JSON.stringify({ detail: refuse }), { status: 400 });
        if (path.endsWith("/write-off/several")) {
          const done = { cards: ["CL-000001", "CL-000004"], cost_cents: 1000, left_out: [], listed: ["CL-000004"] };
          return new Response(JSON.stringify(done));
        }
        const undo = [{ id: 1, old: { location: "" }, now: { location: "Box 3" } }];
        return new Response(JSON.stringify({ changed: 3, cards: [], undo }));
      }
      if (path.endsWith("/filter-choices")) {
        return new Response(JSON.stringify({ sports: [], lots: [], assigned_to: [], locations: [] }));
      }
      if (path.endsWith("/teams")) return new Response(JSON.stringify(TEAMS));
      if (path.includes("/title-suggestions")) return new Response("[]");
      if (path.endsWith("/contents")) return new Response(JSON.stringify({ cards: 5, sold_in_app: 0 }));
      return new Response(JSON.stringify(listed), { headers: { "X-Total-Count": "5" } });
    });
    render(<CardTable onImported={onImported} />);
    await screen.findByText("TEST card 1");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("selects a range and moves it to a new location with only the keyboard, then offers undo", async () => {
    const table = screen.getByLabelText("Cards. Press ? for keys");
    table.focus();
    fireEvent.keyDown(table, { key: "ArrowDown" });
    fireEvent.keyDown(table, { key: " " });
    fireEvent.keyDown(table, { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(table, { key: "ArrowDown", shiftKey: true });
    expect(screen.getByText("3 selected")).toBeInTheDocument();

    fireEvent.keyDown(table, { key: "e" });
    const form = screen.getByRole("form", { name: "Change the selected cards" });
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Box 3" } });
    fireEvent.submit(form);
    expect(screen.getByText("Change 3 cards: location to Box 3")).toBeInTheDocument();
    fireEvent.submit(form);

    await screen.findByText(/Saved: location to Box 3/);
    expect(sent[0]).toEqual({
      path: "/api/inventory/cards/bulk",
      body: { card_ids: [1, 2, 3], changes: { location: "Box 3" } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(sent[1].path).toBe("/api/inventory/cards/bulk/undo"));
  });

  it("shift-clicks a range, and shows the server's reason when it refuses, naming the card", async () => {
    fireEvent.click(screen.getByLabelText("Select CL-000001"));
    fireEvent.click(screen.getByLabelText("Select CL-000004"), { shiftKey: true });
    expect(screen.getByText("4 selected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Change selected (E)" }));
    refuse = "The lot TEST has cards bought on another date: CL-000004. Nothing was changed.";
    fireEvent.change(screen.getByLabelText("Lot"), { target: { value: "TEST" } });
    const form = screen.getByRole("form", { name: "Change the selected cards" });
    expect(screen.getByText(/doesn't change anything on eBay/)).toBeInTheDocument();
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(await screen.findByRole("alert")).toHaveTextContent("CL-000004");
  });

  it("gives several cards away with one reason, and says which may still be on eBay", async () => {
    fireEvent.click(screen.getByLabelText("Select CL-000001"));
    fireEvent.click(screen.getByLabelText("Select CL-000004"));
    fireEvent.click(screen.getByRole("button", { name: "Lost, damaged or given away" }));
    fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: "given_away" } });
    expect(screen.getByText("Debit 6000 Advertising")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Give them away" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/What for/), { target: { value: "TEST raffle" } });
    fireEvent.click(save);
    await waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(sent[0].body).toMatchObject({ card_ids: [1, 4], given_away: true, reason: "TEST raffle", post_now: false });
    expect(onImported.mock.calls[0][0]).toContain("off eBay if they are still there: CL-000004");
  });

  it("clears a print run beyond the preview only after a person agrees (#483)", async () => {
    fireEvent.click(screen.getByLabelText("Select CL-000001"));
    fireEvent.click(screen.getByLabelText("Select CL-000005"), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Change selected (E)" }));
    const form = screen.getByRole("form", { name: "Change the selected cards" });
    fireEvent.change(within(form).getByLabelText("Serial numbered?"), { target: { value: "No" } });
    fireEvent.submit(form);
    expect(screen.getByRole("alert")).toHaveTextContent("CL-000005 (Numbered 12/99)");
    expect(sent).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Clear them when I save" }));
    expect(screen.getByText("Clears CL-000005 (Numbered 12/99)")).toBeInTheDocument();
    fireEvent.submit(form);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({
      card_ids: [1, 2, 3, 4, 5],
      changes: { numbered_answer: "No" },
      clear: { 5: { print_run: "12/99" } },
    });
  });

  it("names a detail that a card got after everything was selected and saved once (#483)", async () => {
    const table = screen.getByLabelText("Cards. Press ? for keys");
    const form = () => screen.getByRole("form", { name: "Change the selected cards" });
    const selectAllAndEdit = async () => {
      fireEvent.keyDown(table, { key: "a", ctrlKey: true });
      await screen.findByText("5 selected");
      fireEvent.click(screen.getByRole("button", { name: "Change selected (E)" }));
    };
    await selectAllAndEdit();
    listed = CARDS.map((each) => (each.id === 2 ? { ...each, print_run: "7/25" } : each));
    refuse = "CL-000002 has 7/25, and you didn't agree to clear that.";
    fireEvent.change(within(form()).getByLabelText("Serial numbered?"), { target: { value: "No" } });
    fireEvent.submit(form());
    fireEvent.click(screen.getByRole("button", { name: "Clear them when I save" }));
    fireEvent.submit(form());
    expect(await screen.findByRole("alert")).toHaveTextContent("CL-000002 has 7/25");
    await waitFor(() => {
      fireEvent.submit(form());
      expect(screen.getByRole("alert")).toHaveTextContent("CL-000002 (Numbered 7/25), CL-000005 (Numbered 12/99)");
    });
  });

  describe("sport and team (#484)", () => {
    const pickAll = async () => {
      fireEvent.click(await screen.findByLabelText("Select CL-000001"));
      fireEvent.click(screen.getByLabelText("Select CL-000005"), { shiftKey: true });
      fireEvent.click(screen.getByRole("button", { name: "Change selected (E)" }));
      return screen.getByRole("form", { name: "Change the selected cards" });
    };
    const reopen = async (cards: object[]) => {
      cleanup();
      listed = cards;
      render(<CardTable onImported={onImported} />);
      const form = await pickAll();
      return { form, sport: within(form).getByLabelText("Sport"), team: within(form).getByLabelText("Team") };
    };
    const baseball = (id: number, team: string) => ({ ...card(id), sport: "Baseball", team });
    const owls = [1, 2, 3, 4].map((id) => baseball(id, "TEST Owls"));

    it("changes the team of cards that share a sport, and offers only its teams", async () => {
      const { form, team } = await reopen([...owls, baseball(5, "Atlanta Braves")]);
      expect(team).toBeEnabled();
      await waitFor(() => expect(form.querySelector('option[value="Detroit Tigers"]')).not.toBeNull());
      expect(form.querySelector('option[value="Detroit Pistons"]')).toBeNull();
      fireEvent.change(team, { target: { value: "Detroit Tigers" } });
      fireEvent.submit(form);
      expect(screen.getByText("Replaces the team on 5 cards")).toBeInTheDocument();
      fireEvent.submit(form);
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].body).toEqual({ card_ids: [1, 2, 3, 4, 5], changes: { team: "Detroit Tigers" } });
    });

    it("keeps Team off while a fifth card has another sport, and lets unrelated changes through", async () => {
      const { form, team } = await reopen([...owls, { ...card(5), sport: "Basketball", team: "Atlanta Braves" }]);
      expect(team).toBeDisabled();
      expect(form).toHaveTextContent("Pick one sport above, or cards of one sport.");
      fireEvent.change(within(form).getByLabelText("Location"), { target: { value: "Box 3" } });
      fireEvent.submit(form);
      fireEvent.submit(form);
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0].body).toEqual({ card_ids: [1, 2, 3, 4, 5], changes: { location: "Box 3" } });
    });

    it("flags another sport's team beyond the preview, and clears only that one after a person agrees", async () => {
      const { form, sport } = await reopen([...owls, baseball(5, "Atlanta Braves")]);
      await waitFor(() => expect(form.querySelector('option[value="Detroit Tigers"]')).not.toBeNull());
      fireEvent.change(sport, { target: { value: "Basketball" } });
      expect(form).toHaveTextContent("Pick the team, or leave it blank.");
      expect(form.querySelector('option[value="Detroit Tigers"]')).toBeNull();
      fireEvent.submit(form);
      expect(screen.getByRole("alert")).toHaveTextContent("CL-000005 (Team Atlanta Braves)");
      expect(screen.getByRole("alert")).not.toHaveTextContent("CL-000001");
      expect(sent).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Clear them when I save" }));
      expect(screen.getByText("Clears the team on 1 card")).toBeInTheDocument();
      fireEvent.submit(form);
      await waitFor(() => expect(sent).toHaveLength(1));
      const body = {
        card_ids: [1, 2, 3, 4, 5],
        changes: { sport: "Basketball" },
        clear: { 5: { team: "Atlanta Braves" } },
      };
      expect(sent[0].body).toEqual(body);
    });

    it("sends nothing when it is cancelled", async () => {
      const { form, sport } = await reopen([...owls, baseball(5, "Atlanta Braves")]);
      fireEvent.change(sport, { target: { value: "Basketball" } });
      fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
      expect(form).not.toBeInTheDocument();
      expect(sent).toEqual([]);
    });
  });

  it("clears the selection when the search changes", async () => {
    fireEvent.click(screen.getByLabelText("Select CL-000002"));
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Title, player/), { target: { value: "TEST" } });
    await waitFor(() => expect(screen.queryByText("1 selected")).not.toBeInTheDocument());
  });
});
