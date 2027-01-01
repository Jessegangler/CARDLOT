import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardTable } from "./CardTable";

let contents = { cards: 0, sold_in_app: 0 };
let posted: { path: string; body: unknown }[] = [];
let uploadAnswer = () => new Response(JSON.stringify([{ kind: "inventory_sheet", summary: "5 cards", payouts: [] }]));

beforeEach(() => {
  posted = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push({ path, body: init.body });
      if (path.endsWith("/uploads")) return uploadAnswer();
      if (path.endsWith("/import-previews")) return new Response(JSON.stringify({ detail: "TEST" }), { status: 400 });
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

  it("hands any other spreadsheet to the window that asks what its columns are", async () => {
    contents = { cards: 0, sold_in_app: 0 };
    uploadAnswer = () => new Response(JSON.stringify({ detail: "TEST.xlsx is not it." }), { status: 400 });
    render(<CardTable onImported={vi.fn()} />);
    await screen.findByText("Inventory empty");
    fireEvent.change(screen.getByLabelText("Inventory spreadsheet"), { target: { files: [SHEET] } });
    await waitFor(() => expect(posted.map(({ path }) => path)).toContain("/api/inventory/import-previews"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("is not offered while there are cards", async () => {
    contents = { cards: 3, sold_in_app: 1 };
    render(<CardTable onImported={vi.fn()} />);
    expect(await screen.findByText("No cards match.")).toBeInTheDocument();
    expect(screen.queryByText("Inventory empty")).not.toBeInTheDocument();
  });
});
