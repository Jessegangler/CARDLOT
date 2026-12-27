import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setPermissions } from "../../lib/whoIsIn";
import { ConnectionsTab } from "./ConnectionsTab";
import type { ConnectionState } from "./connectionsApi";

const row = (key: ConnectionState["key"], state: ConnectionState["state"] = "not_connected"): ConnectionState => ({
  key,
  state,
  problem: "",
  checked_at: null,
  from_settings: false,
  account: "",
  unfinished: false,
});

/** The server: `rows` is what it says now, `answers` what single calls answer, `place` the guide's saved step. */
let rows: ConnectionState[];
let place: Record<string, unknown>;
let answers: Record<string, () => Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  rows = [row("bank"), row("ebay"), row("whatnot"), row("youtube")];
  place = {};
  answers = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      const call = `${init.method} ${path}`;
      if (answers[call]) return answers[call]();
      if (call === "GET /api/connections") return json(rows);
      if (call === "GET /api/health") return json({ practice_copy: false });
      if (call === "GET /api/users/me/views/connections") return json(place);
      if (call === "PUT /api/users/me/views/connections") {
        place = JSON.parse(String(init.body));
        return json(place);
      }
      throw new Error(`Not expected: ${call}`);
    }),
  );
});

afterEach(() => {
  cleanup();
  setPermissions(undefined);
  vi.unstubAllGlobals();
});

const paste = (box: string, text: string) =>
  fireEvent.paste(screen.getByLabelText(box), { clipboardData: { getData: () => text } });

it("goes from the key to connected, and never says so before the server does", async () => {
  place = { youtube: 5 }; // left at the key, and opens there again
  answers["POST /api/connections/youtube/key"] = () => json({ detail: "TEST: this isn't the key." }, 400);
  render(<ConnectionsTab />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Connect YouTube" }))[0]);
  expect(await screen.findByText("Step 5 of 6")).toBeInTheDocument();

  paste("YouTube key", " TEST-wrong ");
  expect(await screen.findByRole("alert")).toHaveTextContent("TEST: this isn't the key.");
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

  answers["POST /api/connections/youtube/key"] = () => json(row("youtube"));
  fireEvent.change(screen.getByLabelText("YouTube key"), { target: { value: "TEST-right" } });
  fireEvent.click(screen.getByRole("button", { name: "Check the key" }));
  expect(await screen.findByText(/The key works/)).toBeInTheDocument();
  expect(screen.getByLabelText("YouTube key")).toHaveValue("");
  expect(screen.queryByText(/You're connected/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));

  const connected = { ...row("youtube", "connected"), account: "@ExampleCardShop" };
  answers["POST /api/connections/youtube/channel"] = () => json(connected);
  paste("Channel name", "@ExampleCardShop");
  expect(await screen.findByRole("heading", { name: "You're connected to YouTube" })).toBeInTheDocument();
  await waitFor(() => expect(place).toEqual({ youtube: 0 }));

  rows = [row("bank"), row("ebay"), row("whatnot"), connected];
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(await screen.findByText("1 of 4 connected")).toBeInTheDocument();
});

it("says what is wrong with a broken one, and changes by itself once it works", async () => {
  rows[3] = { ...row("youtube", "broken"), problem: "TEST: the key was deleted." };
  answers["POST /api/connections/youtube/check"] = () => {
    rows[3] = row("youtube", "connected");
    return json(rows[3]);
  };
  render(<ConnectionsTab />);
  expect(await screen.findByText(/TEST: the key was deleted/)).toBeInTheDocument();
  expect(screen.getByText("0 of 4 connected")).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
  expect(await screen.findByText("You're connected to YouTube.")).toBeInTheDocument();
});

it("lets someone who stopped after the key remove it", async () => {
  rows[3] = { ...row("youtube"), unfinished: true };
  answers["DELETE /api/connections/youtube"] = () => {
    rows[3] = row("youtube");
    return json(rows[3]);
  };
  render(<ConnectionsTab />);
  fireEvent.click(await screen.findByRole("button", { name: "Remove the key" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Remove the key" })).toBeNull());
});

it("tells someone who may not connect who can", async () => {
  setPermissions(["see_books"]);
  render(<ConnectionsTab />);
  expect((await screen.findAllByText("Ask the owner to connect YouTube.")).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: /^Connect/ })).toBeNull();
});
