import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardTable } from "./CardTable";

const CARD = {
  id: 1,
  serial: "CL-000001",
  description: "TEST Rookie",
  status: "hold",
  cost_cents: 500,
  group_count: 1,
  lot: "TEST lot",
  purchase_date: null,
  listed_price_cents: null,
  listed_date: null,
  sport: "Hockey",
  assigned_to: "",
  location: "",
  times_shown: 0,
};
const CHOICES = {
  sports: ["", "Hockey"],
  lots: ["TEST lot"],
  assigned_to: [""],
  locations: [""],
  players: ["", "Test Alpha"],
};

let choices: object = CHOICES;
let requested: URLSearchParams[] = [];
/** What the server has for this person's setup; null makes loading it fail. */
let settings: object | null = {};
let saved: { filters: object; columns: string[] }[] = [];
const headings = () =>
  screen
    .getAllByRole("columnheader")
    .slice(1)
    .map((heading) => heading.textContent);
const latest = () => requested[requested.length - 1];

describe("card table", () => {
  beforeEach(async () => {
    requested = [];
    choices = CHOICES;
    settings = {};
    saved = [];
    vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
      if (path.endsWith("/me/views/inventory")) {
        if (init.method === "PUT") saved.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify(settings ?? {}), { status: settings ? 200 : 500 });
      }
      if (path.endsWith("/filter-choices")) return new Response(JSON.stringify(choices));
      if (path.includes("/title-suggestions")) return new Response("[]");
      if (path.endsWith("/contents")) return new Response(JSON.stringify({ cards: 1, sold_in_app: 0 }));
      requested.push(new URL(path, "http://test").searchParams);
      return new Response(JSON.stringify([CARD]), { headers: { "X-Total-Count": "1" } });
    });
    render(<CardTable onImported={vi.fn()} />);
    await screen.findByText("TEST Rookie");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("searches the server as you type, once the typing pauses", async () => {
    const before = requested.length;
    const box = screen.getByPlaceholderText(/Title, player/);
    fireEvent.change(box, { target: { value: "rook" } });
    fireEvent.change(box, { target: { value: "rookie" } });
    await waitFor(() => expect(latest().get("search")).toBe("rookie"));
    expect(requested.length).toBe(before + 1);
  });

  it("filters by several details at once, shows them as chips, and Reset filters takes them off", async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Hockey" }));
    fireEvent.click(screen.getByRole("button", { name: "Player: any" }));
    fireEvent.click(screen.getByLabelText("Test Alpha"));
    fireEvent.click(screen.getByLabelText("Not filled in"));
    fireEvent.click(screen.getByRole("button", { name: "Rookie: any" }));
    fireEvent.change(screen.getByLabelText("Lowest cost"), { target: { value: "2.50" } });
    await waitFor(() => expect(latest().get("cost_min_cents")).toBe("250"));
    expect(latest().getAll("player")).toEqual(["Test Alpha", ""]);
    expect([latest().get("sport"), latest().get("is_rookie")]).toEqual(["Hockey", "true"]);
    expect(screen.getByLabelText("Lowest cost")).toHaveValue("2.50");
    expect(screen.getByRole("button", { name: /^Filters\s*4$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Take off Test Alpha" }));
    await waitFor(() => expect(latest().getAll("player")).toEqual([""]));
    await waitFor(() => expect(saved.at(-1)?.filters).toMatchObject({ sport: ["Hockey"], player: [""] }));

    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await waitFor(() => expect(latest().has("cost_min_cents")).toBe(false));
    expect(latest().has("sport")).toBe(false);
    expect(screen.getByLabelText("Lowest cost")).toHaveValue("");
  });

  it("filters on an extra field, and only offers it when cards have one", async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    await screen.findByRole("button", { name: "Hockey" });
    expect(screen.queryByLabelText("Extra field")).toBeNull();
    cleanup();
    choices = { ...CHOICES, extra_fields: ["Mood"] };
    render(<CardTable onImported={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Filters/ }));
    fireEvent.change(await screen.findByLabelText("Extra field"), { target: { value: "Mood" } });
    fireEvent.change(screen.getByLabelText("Extra field contains"), { target: { value: "sunny" } });
    await waitFor(() => expect(latest().get("extra_contains")).toBe("sunny"));
    expect(latest().get("extra_field")).toBe("Mood");
    fireEvent.click(screen.getByRole("button", { name: "Take off Extra field has sunny" }));
    await waitFor(() => expect(latest().has("extra_contains")).toBe(false));
  });

  it("opens with this person's filters and columns, but a search from the top bar covers every card", async () => {
    cleanup();
    settings = {
      filters: { sport: ["Hockey"], gone: ["x"] },
      view: "sold",
      columns: ["serial", "gone", "description"],
    };
    render(<CardTable onImported={vi.fn()} />);
    await screen.findByText("TEST Rookie");
    expect([latest().get("sport"), latest().get("status")]).toEqual(["Hockey", "sold"]);
    expect(headings()).toEqual(["Serial # ▲", "Card title"]);
    cleanup();
    render(<CardTable onImported={vi.fn()} initialSearch="rookie" />);
    await screen.findByText("TEST Rookie");
    expect([latest().has("sport"), latest().has("status")]).toEqual([false, false]);
    expect(saved).toEqual([]);
  });

  it("adds, moves and resets columns, and saves them", async () => {
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    fireEvent.click(screen.getByLabelText("Player"));
    fireEvent.click(screen.getByRole("button", { name: "Move Card title up" }));
    expect(headings().slice(0, 2)).toEqual(["Card title", "Status"]);
    expect(headings().at(-1)).toBe("Player");
    expect(screen.getByRole("checkbox", { name: "Card title" })).toBeDisabled();
    await waitFor(() => expect(saved.at(-1)?.columns).toContain("player"));

    fireEvent.dragStart(screen.getByRole("columnheader", { name: "Player" }));
    fireEvent.drop(screen.getByRole("columnheader", { name: "Card title" }));
    expect(headings()[0]).toBe("Player");
    fireEvent.click(screen.getByRole("button", { name: "Reset columns" }));
    expect(headings().slice(0, 2)).toEqual(["Status", "Card title"]);
  });

  it("does not overwrite settings it could not load", async () => {
    cleanup();
    settings = null;
    render(<CardTable onImported={vi.fn()} />);
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sold" }));
    cleanup();
    expect(saved).toEqual([]);
  });

  it("marks the title as the wide column and shows the serial under it", () => {
    const wide = document.querySelectorAll("tbody .card-table-title");
    expect(wide).toHaveLength(1);
    expect(wide[0]).toHaveTextContent("TEST RookieCL-000001");
  });

  it("sorts on the server", async () => {
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Total cost" })));
    expect([latest().get("sort"), latest().get("descending")]).toEqual(["cost_cents", "true"]);
  });
});
