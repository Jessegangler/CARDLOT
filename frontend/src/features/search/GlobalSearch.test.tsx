import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalSearch } from "./GlobalSearch";

const card = {
  kind: "card",
  title: "TEST Rookie Auto",
  detail: "CL-000412 · hold",
  card_id: 7,
  entry_id: null,
  payout_id: null,
};

function reply(query: string) {
  const groups =
    query === "zzz" ? [] : [{ kind: "card", total: query === "rookie" ? 38 : 1, results: [{ ...card }] }];
  return new Response(JSON.stringify({ query, groups }), { headers: { "Content-Type": "application/json" } });
}

describe("search from anywhere (#148)", () => {
  const actions = { openFound: vi.fn(), openPage: vi.fn(), allCards: vi.fn() };
  let answers: Map<string, (response: Response) => void>;

  beforeEach(() => {
    Object.values(actions).forEach((action) => action.mockClear());
    answers = new Map();
    vi.stubGlobal(
      "fetch",
      vi.fn((path: string) => {
        const query = new URL(path, "http://test").searchParams.get("q") ?? "";
        return new Promise<Response>((resolve) => answers.set(query, resolve));
      }),
    );
    render(<GlobalSearch {...actions} />);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const box = () => screen.getByRole("combobox", { name: "Search everything" });

  it("opens with Ctrl+K, and Enter on a serial opens that card", async () => {
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    fireEvent.change(box(), { target: { value: "CL-000412" } });
    await waitFor(() => expect(answers.has("CL-000412")).toBe(true));
    await act(async () => answers.get("CL-000412")!(reply("CL-000412")));
    expect(await screen.findByRole("option", { name: /TEST Rookie Auto/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(actions.openFound).toHaveBeenCalledWith(expect.objectContaining({ card_id: 7 }));
  });

  it("drops an answer that arrives after a newer search", async () => {
    fireEvent.change(box(), { target: { value: "rook" } });
    await waitFor(() => expect(answers.has("rook")).toBe(true));
    fireEvent.change(box(), { target: { value: "zzz" } });
    await waitFor(() => expect(answers.has("zzz")).toBe(true));
    await act(async () => answers.get("zzz")!(reply("zzz")));
    await act(async () => answers.get("rook")!(reply("rook")));
    expect(screen.getByText("Nothing found for “zzz”.")).toBeInTheDocument();
    expect(screen.queryByText("TEST Rookie Auto")).not.toBeInTheDocument();
  });

  it("offers See all, moves with the arrows, and finds pages by name", async () => {
    fireEvent.change(box(), { target: { value: "rookie" } });
    await waitFor(() => expect(answers.has("rookie")).toBe(true));
    await act(async () => answers.get("rookie")!(reply("rookie")));
    await screen.findByText("See all 38 cards →");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(actions.allCards).toHaveBeenCalledWith("rookie");

    fireEvent.change(box(), { target: { value: "mileage" } });
    fireEvent.click(await screen.findByRole("option", { name: /Mileage log/ }));
    expect(actions.openPage).toHaveBeenCalledWith({ screen: "ops", ops: "miles" });
  });

  it("leaves / alone while typing in another box, and closes on Escape", () => {
    const other = document.createElement("input");
    document.body.appendChild(other);
    fireEvent.keyDown(other, { key: "/" });
    expect(box()).not.toHaveFocus();
    other.remove();
    fireEvent.change(box(), { target: { value: "x" } });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
