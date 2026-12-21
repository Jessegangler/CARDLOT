import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardSearchBox } from "./CardSearchBox";

const FLAGG = "2025 TEST Cooper Flagg";
const KUPP = "2017 TEST Cooper Kupp";
const onSearch = vi.fn();
const fetchMock = vi.fn();

/** The box with its text kept by a parent, as the card table does. */
function Box() {
  const [typed, setTyped] = useState("");
  return <CardSearchBox typed={typed} statuses={["hold", "listed"]} onType={setTyped} onSearch={onSearch} />;
}

const box = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Search" });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const press = (key: string) => fireEvent.keyDown(box(), { key });

describe("CardSearchBox", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async () =>
      Response.json([
        { title: FLAGG, cards: 2 },
        { title: KUPP, cards: 1 },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Box />);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("drops down the matching titles while typing, for the cards the table shows", async () => {
    expect(screen.queryByRole("listbox")).toBeNull();
    type("c");
    type("coo");
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([`${FLAGG}2 cards`, `${KUPP}1 card`]);
    expect(options[0].querySelector("b")?.textContent).toBe("Coo");
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      "/api/inventory/cards/title-suggestions?search=coo&status=hold&status=listed",
    ]);
  });

  it("drops titles that stop fitting straight away, before the server answers", async () => {
    type("coo");
    await screen.findAllByRole("option");
    type("cooper f");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    type("");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("searches for the title that is clicked and closes", async () => {
    type("coo");
    fireEvent.click(await screen.findByRole("option", { name: /Kupp/ }));
    expect(onSearch).toHaveBeenCalledExactlyOnceWith(KUPP);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("picks with the arrow keys, and Enter alone searches for what was typed", async () => {
    type("coo");
    await screen.findAllByRole("option");
    press("ArrowDown");
    expect(screen.getByRole("option", { selected: true }).textContent).toContain(FLAGG);
    press("ArrowUp");
    press("Enter");
    expect(onSearch).toHaveBeenLastCalledWith(KUPP);

    type("cooper");
    press("Enter");
    expect(onSearch).toHaveBeenLastCalledWith("cooper");
  });

  it("closes on Escape", async () => {
    type("coo");
    await screen.findAllByRole("option");
    press("Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows the reason when the server refuses", async () => {
    fetchMock.mockImplementation(async () => Response.json({ detail: "Sign in first." }, { status: 401 }));
    type("coo");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Sign in first."));
  });
});
