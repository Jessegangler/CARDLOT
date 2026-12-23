import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UpdateNote } from "./UpdateNote";
import { UpdatingScreen } from "./UpdatingScreen";

const NEWS = { running: null, newest: null, newer: true, changes: ["TEST change (#1)"] };
const DONE = {
  state: "done",
  step: "",
  updated: false,
  message: "The new version did not start. TEST version is back.",
};

/** `update` is what /api/update says; the update program itself never answers here. */
function serve(update: unknown, refuse = "") {
  const asked: string[] = [];
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? "GET"} ${path}`);
      if (path.startsWith("http://127.0.0.1")) throw new TypeError("TEST: not there");
      if (path === "/api/version") return answer(NEWS);
      if (init?.method === "POST" && refuse) return answer({ detail: refuse }, 400);
      return answer(update);
    }),
  );
  return asked;
}

describe("Update CARDLOT (#257)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks once before anything starts, and says why it can't", async () => {
    const asked = serve(null, "A card show is open. Close it first. Nothing was changed.");
    render(<UpdateNote canUpdate />);
    fireEvent.click(await screen.findByRole("button", { name: "Update CARDLOT", hidden: true }));
    expect(asked).not.toContain("POST /api/update");
    fireEvent.click(screen.getByRole("button", { name: "Update now", hidden: true }));
    expect(await screen.findByText(/A card show is open/)).toBeInTheDocument();
    expect(screen.queryByText("Updating CARDLOT…")).not.toBeInTheDocument();
  });

  it("says after an update that went back what happened, until someone has read it", async () => {
    const asked = serve(DONE);
    render(<UpdateNote canUpdate />);
    expect(await screen.findByText(DONE.message)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByText(DONE.message)).not.toBeInTheDocument();
    await waitFor(() => expect(asked).toContain("DELETE /api/update"));
  });

  it("loads the page again once CARDLOT is back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    serve(DONE);
    const reload = vi.fn();
    render(<UpdatingScreen reload={reload} />);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2100);
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
  });
});
