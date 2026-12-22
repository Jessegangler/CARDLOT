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
const CHOICES = { sports: ["", "Hockey"], lots: ["TEST lot"], assigned_to: [""], locations: [""] };

let requested: URLSearchParams[] = [];
const latest = () => requested[requested.length - 1];

describe("card table", () => {
  beforeEach(async () => {
    requested = [];
    vi.stubGlobal("fetch", async (path: string) => {
      if (path.endsWith("/filter-choices")) return new Response(JSON.stringify(CHOICES));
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

  it("filters on the server, and Clear all takes every filter off", async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    await screen.findByRole("option", { name: "Hockey" });
    fireEvent.change(screen.getByLabelText("Sport"), { target: { value: "=" } });
    fireEvent.change(screen.getByLabelText("Lowest cost"), { target: { value: "2.50" } });
    await waitFor(() => expect(latest().get("cost_min_cents")).toBe("250"));
    expect(latest().get("sport")).toBe("");
    expect(screen.getByLabelText("Lowest cost")).toHaveValue("2.50");
    expect(screen.getByRole("button", { name: /^Filters\s*2$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(latest().has("cost_min_cents")).toBe(false));
    expect(latest().has("sport")).toBe(false);
    expect(screen.getByLabelText("Lowest cost")).toHaveValue("");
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
