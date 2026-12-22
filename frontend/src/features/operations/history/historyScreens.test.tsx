import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WeekReel } from "../../home/WeekReel";
import { HistoryTab } from "../../notifications/HistoryTab";
import { quietShow } from "../../events/quietShow.testData";
import { BusinessHistory } from "./BusinessHistory";

const events = [
  { id: 9, at: "2026-12-20T15:12:00", who: "Test Partner", area: "Inventory", text: "Changed CL-000451; team: a -> b" },
  { id: 8, at: "2026-12-20T09:00:00", who: "CARDLOT", area: "Bookkeeping", text: "Received 3 lines from the bank" },
];
const page: { events: typeof events; total: number; area_counts: Record<string, number>; people: string[] } = {
  events,
  total: 3,
  area_counts: { Inventory: 1, Bookkeeping: 2 },
  people: ["CARDLOT", "Test Partner"],
};
const older = { id: 7, at: "2026-12-19T09:00:00", who: "CARDLOT", area: "Bookkeeping", text: "Added the account Test" };

describe("History screens", () => {
  let asked: URLSearchParams[];
  let answer: typeof page;

  beforeEach(() => {
    asked = [];
    answer = page;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        const params = new URL(path, "http://test").searchParams;
        asked.push(params);
        return new Response(JSON.stringify(params.has("before") ? { ...answer, events: [older] } : answer));
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("Operations shows the server's log, filters it there and opens an event's card", async () => {
    const goTo = vi.fn();
    render(<BusinessHistory v={{ goTo }} />);
    const newestDay = (await screen.findAllByRole("heading", { level: 3 }))[0];
    expect(newestDay).toHaveTextContent("Dec 20, 2026");
    expect(newestDay.parentElement).toHaveTextContent("Test Partner changed CL-000451");
    fireEvent.click(screen.getByRole("button", { name: "Inventory ›" }));
    expect(goTo).toHaveBeenCalledWith({ screen: "inventory", tab: "db", card: "CL-000451" });

    fireEvent.click(screen.getByRole("button", { name: "Test Partner" }));
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "team" } });
    await waitFor(() => {
      const last = asked[asked.length - 1];
      expect([last.get("who"), last.get("q")]).toEqual(["Test Partner", "team"]);
    });
  });

  it("Operations loads older events on request", async () => {
    render(<BusinessHistory v={{ goTo: vi.fn() }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show older (1 more)" }));
    expect(await screen.findByText(/added the account Test/)).toBeInTheDocument();
    expect(asked[asked.length - 1].get("before")).toBe("8");
    expect(screen.queryByRole("button", { name: /Show older/ })).toBeNull();
  });

  it("plays the recap of a card show from its line", async () => {
    const line = { id: 9, at: "2026-12-20T22:10:00Z", who: "Test Partner", area: "Sales", card_show_id: 7 };
    const text = "Closed the card show TEST Novi show, 0 sales. It's a wrap!";
    const history = { events: [{ ...line, text, recap: true }], total: 1, area_counts: {}, people: [] };
    vi.stubGlobal("fetch", async (path: string) => {
      return new Response(JSON.stringify(path.includes("/7/results") ? quietShow : history));
    });
    render(<BusinessHistory v={{ goTo: vi.fn(), me: "jaren" }} />);
    fireEvent.click(await screen.findByRole("button", { name: /Recap/ }));
    expect(await screen.findByRole("dialog", { name: "Recap of TEST Novi show" })).toBeInTheDocument();
  });

  it("Notifications asks for whole days", async () => {
    render(<HistoryTab />);
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-19" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-20" } });
    await waitFor(() => expect(asked[asked.length - 1].get("until")).toBe(new Date(2026, 11, 21).toISOString()));
    expect(asked[asked.length - 1].get("since")).toBe(new Date(2026, 11, 19).toISOString());
  });

  it("say so when nothing has been done yet", async () => {
    answer = { events: [], total: 0, area_counts: {}, people: [] };
    render(<BusinessHistory v={{ goTo: vi.fn() }} />);
    expect(await screen.findByText("Nothing has been done in CARDLOT yet.")).toBeInTheDocument();
    render(<WeekReel goTo={vi.fn()} />);
    expect(await screen.findByText(/Nothing has been done in CARDLOT in the last seven days/)).toBeInTheDocument();
  });

  it("This week shows what was done, without the app's own settings", async () => {
    answer = { ...page, events: [{ ...events[0], id: 10, area: "System", text: "Signed in" }, ...events] };
    render(<WeekReel goTo={vi.fn()} />);
    expect(await screen.findByText("1 of 2")).toBeInTheDocument();
    expect(screen.queryByText(/signed in/)).toBeNull();
  });
});
