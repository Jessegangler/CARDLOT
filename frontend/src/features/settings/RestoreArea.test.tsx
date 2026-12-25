import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RestoreArea } from "./RestoreArea";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Restore a backup", () => {
  it("has its own box for Undo, so it works with no backup picked (#263)", async () => {
    const restored = {
      pending: null,
      last: { ok: true, backup: "test.zip", saved_first: "before.zip", reason: "", at: "2026-12-24T19:00:00Z" },
      ebay_on_hold: false,
      cards: [],
    };
    const posted: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init: RequestInit) => {
        if (init.method === "POST") posted.push(path);
        return new Response(JSON.stringify(restored));
      }),
    );
    render(<RestoreArea zips={[]} />);

    const undo = await screen.findByRole("button", { name: "Undo" });
    expect(undo).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Type RESTORE to undo" }), { target: { value: "RESTORE" } });
    fireEvent.click(undo);
    await waitFor(() => expect(posted).toEqual(["/api/backups/restore/undo"]));
  });

  it("online, says CARDLOT restarts by itself instead of asking to close its windows (#81)", async () => {
    const asked = { pending: "test.zip", restarts_itself: true, last: null, ebay_on_hold: false, cards: [] };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(asked))),
    );
    render(<RestoreArea zips={[]} />);

    expect(await screen.findByText(/Putting test.zip back/)).toBeInTheDocument();
    expect(screen.queryByText(/Close both CARDLOT windows/)).toBeNull();
  });
});
