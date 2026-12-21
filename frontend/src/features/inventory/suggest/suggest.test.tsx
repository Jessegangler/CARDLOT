import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardSerialBox } from "./CardSerialBox";
import { NameBox, PlayerBox, TitleBox } from "./FormBoxes";
import { playersInTitles } from "./suggestions";

const fetchMock = vi.fn();
const answer = (rows: unknown[]) => fetchMock.mockImplementation(async () => Response.json(rows));
const askedFor = () => fetchMock.mock.calls.map(([path]) => path);

const box = () => screen.getByRole<HTMLInputElement>("combobox");
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const options = async () => (await screen.findAllByRole("option")).map((option) => option.textContent);
/** Longer than the pause after typing, for checking that nothing is asked for. */
const waitOutThePause = () => new Promise((resolve) => setTimeout(resolve, 250));

/** The boxes with their text kept by a parent, as the forms do. */
function Form({ kind }: { kind: "vendor" | "title" | "player" | "serial" }) {
  const [text, setText] = useState("");
  const shared = { value: text, onChange: setText };
  if (kind === "vendor") return <NameBox kind="vendor" label="Vendor" {...shared} />;
  if (kind === "title") return <TitleBox label="Title" {...shared} />;
  if (kind === "player") return <PlayerBox label="Player" {...shared} />;
  return <CardSerialBox {...shared} taken={["CL-000002"]} />;
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("NameBox", () => {
  it("suggests the vendors used before and fills in the one picked", async () => {
    answer([
      { name: "TEST Pastime", times_used: 3 },
      { name: "Pastor TEST", times_used: 1 },
      { name: "Pastel TEST", times_used: 0 },
    ]);
    render(<Form kind="vendor" />);
    type("past");
    expect(await options()).toEqual(["TEST Pastimeused 3 times", "Pastor TESTused once", "Pastel TEST"]);
    expect(askedFor()).toEqual(["/api/names/suggestions?kind=vendor&search=past"]);
    fireEvent.click(screen.getByRole("option", { name: /Pastime/ }));
    expect(box().value).toBe("TEST Pastime");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("keeps a new name as typed", async () => {
    answer([]);
    render(<Form kind="vendor" />);
    type("Brand New TEST");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box().value).toBe("Brand New TEST");
  });
});

describe("TitleBox", () => {
  it("suggests titles once there is a word, not for a year on its own", async () => {
    answer([{ title: "2017 TEST Cooper Kupp", cards: 1 }]);
    render(<Form kind="title" />);
    type("2017");
    await waitOutThePause();
    expect(fetchMock).not.toHaveBeenCalled();
    type("2017 t");
    expect(await options()).toEqual(["2017 TEST Cooper Kupp1 card"]);
  });
});

describe("PlayerBox", () => {
  it("fills in the name of a player found in the titles", async () => {
    answer([{ title: "2025 Topps Chrome - Cooper Flagg #1", cards: 2 }]);
    render(<Form kind="player" />);
    type("coop");
    expect(await options()).toEqual(["Cooper Flagg2 cards"]);
    fireEvent.click(screen.getByRole("option"));
    expect(box().value).toBe("Cooper Flagg");
  });

  it("counts a player's titles together and leaves out matches that are not the name", () => {
    const titles = [
      { title: "2025 Topps Chrome - Cooper Flagg #1", cards: 1 },
      { title: "2017 Panini Prizm - Cooper Kupp #2", cards: 2 },
      { title: "2025 Panini Prizm - Cooper Flagg #3", cards: 3 },
      { title: "2025 Topps Chrome - Alex Cooper #4", cards: 9 },
    ];
    expect(playersInTitles(titles, "Coop").map(({ title, note }) => [title, note])).toEqual([
      ["Cooper Flagg", "4 cards"],
      ["Cooper Kupp", "2 cards"],
      ["Alex Cooper", "9 cards"],
    ]);
    expect(playersInTitles(titles, "chrome")).toEqual([]);
  });
});

describe("CardSerialBox", () => {
  it("finds a card by its title or serial, and shows which card was picked", async () => {
    answer([
      { serial: "CL-000001", description: "2025 TEST Cooper Flagg" },
      { serial: "CL-000002", description: "2017 TEST Cooper Kupp" },
    ]);
    render(<Form kind="serial" />);
    type("coop");
    // The second one is already on the form.
    expect(await options()).toEqual(["2025 TEST Cooper FlaggCL-000001"]);
    expect(askedFor()).toEqual(["/api/inventory/cards/suggestions?search=coop&status=hold&status=listed"]);
    type("0001");
    expect(await options()).toEqual(["2025 TEST Cooper FlaggCL-000001"]);
    fireEvent.click(screen.getByRole("option"));
    expect(box().value).toBe("CL-000001");
    expect(screen.getByText("2025 TEST Cooper Flagg")).toBeTruthy();
    type("CL-9");
    expect(screen.queryByText("2025 TEST Cooper Flagg")).toBeNull();
  });
});
