import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardTable } from "../cards/CardTable";
import { ClearInventoryButton } from "./ClearInventoryButton";

let contents = { cards: 0, sold_in_app: 0 };
let posted: { path: string; body: unknown }[] = [];
let uploadAnswer = () => new Response(JSON.stringify([{ kind: "inventory_sheet", summary: "5 cards", payouts: [] }]));

beforeEach(() => {
  posted = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push({ path, body: init.body });
      if (path.endsWith("/uploads")) return uploadAnswer();
      return new Response(JSON.stringify({ removed: 5, kept: 2, backup: "TEST.db" }));
    }
    if (path.endsWith("/contents")) return new Response(JSON.stringify(contents));
    if (path.endsWith("/filter-choices")) {
      return new Response(JSON.stringify({ sports: [], lots: [], assigned_to: [], locations: [] }));
    }
    return new Response("[]", { headers: { "X-Total-Count": "0" } });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SHEET = new File(["TEST"], "TEST inventory.xlsx");

describe("an empty inventory", () => {
  it("takes the inventory sheet dropped on it", async () => {
    contents = { cards: 2, sold_in_app: 2 };
    const onImported = vi.fn();
    render(<CardTable onImported={onImported} />);
    const area = (await screen.findByText("Inventory empty")).parentElement!;
    fireEvent.drop(area, { dataTransfer: { files: [SHEET] } });
    await waitFor(() => expect(onImported).toHaveBeenCalledWith("Inventory imported: 5 cards"));
    const form = posted[0].body as FormData;
    expect([form.get("expected_kind"), (form.get("files") as File).name]).toEqual([
      "inventory_sheet",
      "TEST inventory.xlsx",
    ]);
  });

  it("shows why another file is refused, and stays open for the right one", async () => {
    contents = { cards: 0, sold_in_app: 0 };
    uploadAnswer = () => new Response(JSON.stringify({ detail: "TEST.xlsx is not it." }), { status: 400 });
    render(<CardTable onImported={vi.fn()} />);
    await screen.findByText("Inventory empty");
    fireEvent.change(screen.getByLabelText("Inventory spreadsheet"), { target: { files: [SHEET] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("TEST.xlsx is not it.");
    expect(screen.getByRole("button", { name: "Choose the file" })).toBeEnabled();
  });

  it("is not offered while there are cards", async () => {
    contents = { cards: 3, sold_in_app: 1 };
    render(<CardTable onImported={vi.fn()} />);
    expect(await screen.findByText("No cards match.")).toBeInTheDocument();
    expect(screen.queryByText("Inventory empty")).not.toBeInTheDocument();
  });
});

describe("the test button that empties the inventory", () => {
  it("asks first, says what goes and what stays, and does nothing on Cancel", async () => {
    contents = { cards: 7, sold_in_app: 2 };
    const onCleared = vi.fn();
    render(<ClearInventoryButton onCleared={onCleared} />);
    const ask = () => fireEvent.click(screen.getByRole("button", { name: "Test: empty inventory" }));
    ask();
    expect(await screen.findByText("5 cards")).toBeInTheDocument();
    expect(screen.getByText(/2 cards sold in the app will stay/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(posted).toEqual([]);

    ask();
    await screen.findByText("5 cards");
    fireEvent.click(screen.getByRole("button", { name: "Yes, empty it" }));
    await waitFor(() => expect(onCleared).toHaveBeenCalledWith(expect.stringContaining("5 cards removed")));
    expect(posted.map(({ path }) => path)).toEqual(["/api/inventory/clear"]);
    expect(screen.queryByText("Are you sure?")).not.toBeInTheDocument();
  });
});
