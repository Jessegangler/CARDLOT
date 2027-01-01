import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setPermissions } from "../../lib/whoIsIn";
import { SettingsView } from "../settings/SettingsView";
import type { InHere } from "./betaTestingApi";

const reload = vi.hoisted(() => vi.fn());
vi.mock("./startOver", async (original) => ({
  ...(await original<typeof import("./startOver")>()),
  startOver: reload,
}));

const EMPTY: InHere = {
  cards: 0,
  cost_cents: 0,
  sales: 0,
  journal_entries: 0,
  last_file: null,
  newest_backup: null,
  dummy_files: [{ name: "texas_couple", business: "TEST Couple", about: "TEST piles.", cards: 388, cost_cents: 78250 }],
};
const FILLED = { ...EMPTY, cards: 12, cost_cents: 1500, sales: 2, journal_entries: 3 };

const EMAILS = {
  can_send: false,
  address: "",
  confirmed: false,
  kinds: {},
  times: { summary: false, summary_at: 8, quiet_from: 21, quiet_to: 8 },
};

let practiceCopy = true;
let inHere = EMPTY;
let clearAnswer = () => new Response(JSON.stringify({ backup: "TEST.zip", files_left: 0 }));
let posted: { path: string; body: unknown }[] = [];

beforeEach(() => {
  practiceCopy = true;
  inHere = EMPTY;
  clearAnswer = () => new Response(JSON.stringify({ backup: "TEST.zip", files_left: 0 }));
  posted = [];
  reload.mockClear();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push({ path, body: init.body });
      if (path.endsWith("/clear")) return clearAnswer();
      return new Response(JSON.stringify({ detail: "TEST preview" }), { status: 400 });
    }
    if (path.endsWith("/health")) return new Response(JSON.stringify({ practice_copy: practiceCopy }));
    if (path.endsWith("/beta-testing")) return new Response(JSON.stringify(inHere));
    if (path.endsWith("/download")) return new Response("TEST");
    if (path.endsWith("/alert-emails")) return new Response(JSON.stringify(EMAILS));
    if (path.endsWith("/notification-settings")) return new Response(JSON.stringify({ kinds: [] }));
    return new Response("[]");
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  setPermissions(undefined);
});

function openPage(permissions = ["account"]) {
  setPermissions(permissions);
  const v = {
    settingsTab: "beta-testing",
    openSettings: vi.fn(),
    openPage: vi.fn(),
    inventoryChanged: vi.fn(),
    saySettings: vi.fn(),
  };
  render(<SettingsView v={v} />);
  return v;
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const paths = () => posted.map(({ path }) => path);

describe("Settings › Beta testing (#475)", () => {
  it.each([
    ["the normal CARDLOT", false, ["account"]],
    ["the practice copy, for someone who may not manage backups", true, ["export"]],
  ])("is not in %s, and its address opens the first page", async (_where, isPractice, permissions) => {
    practiceCopy = isPractice;
    openPage(permissions);
    await waitFor(() => expect(screen.getByRole("tab", { name: "Notification settings" })).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("tab", { name: "Beta testing" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Notification settings" })).toHaveAttribute("aria-selected", "true");
  });

  it("hands a dummy file to the normal import, without a question when nothing is in", async () => {
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Load TEST Couple" }));
    expect(await screen.findByRole("dialog", { name: "Bring in a spreadsheet" })).toBeInTheDocument();
    await waitFor(() => expect(paths()).toEqual(["/api/inventory/import-previews"]));
    expect(((posted[0].body as FormData).get("file") as File).name).toBe("texas_couple.csv");
  });

  it("asks first when there is data, and adding clears nothing", async () => {
    inHere = FILLED;
    openPage();
    await screen.findByText("12 cards");
    fireEvent.change(screen.getByLabelText("Your spreadsheet"), { target: { files: [new File(["x"], "TEST.csv")] } });
    const dialog = await screen.findByRole("dialog", { name: "There is data in here already" });
    expect(dialog).toHaveTextContent("12 cards, 2 sales and 3 journal entries");
    expect(posted).toEqual([]);
    press("Add to it");
    await waitFor(() => expect(paths()).toEqual(["/api/inventory/import-previews"]));
    expect(reload).not.toHaveBeenCalled();
  });

  it("clears everything first when asked, and opens the app again after the import", async () => {
    inHere = FILLED;
    window.localStorage.setItem("cardlot.TEST-sale", "old");
    window.localStorage.setItem("cardlot.theme.TEST", "dim");
    openPage();
    await screen.findByText("12 cards");
    press("Load TEST Couple");
    await screen.findByRole("dialog");
    press("Clear everything first");
    await waitFor(() => expect(paths()).toEqual(["/api/beta-testing/clear", "/api/inventory/import-previews"]));
    expect(posted[0].body).toBe('{"what":"everything"}');
    expect(Object.keys(window.localStorage)).toEqual(["cardlot.theme.TEST"]);
    expect(reload).not.toHaveBeenCalled();
    press("Close");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("clears only after the question, and stays when the server refuses", async () => {
    inHere = FILLED;
    clearAnswer = () => new Response(JSON.stringify({ detail: "TEST no backup" }), { status: 400 });
    window.localStorage.setItem("cardlot.TEST-sale", "kept");
    openPage();
    await screen.findByText("12 cards");
    press("Everything");
    press("Cancel");
    expect(posted).toEqual([]);
    press("Everything");
    press("Yes, clear it");
    const dialog = screen.getByRole("dialog", { name: "Clear everything?" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("TEST no backup");
    expect(window.localStorage.getItem("cardlot.TEST-sale")).toBe("kept");
    expect(reload).not.toHaveBeenCalled();
  });

  it("clears only the cards without opening the app again", async () => {
    inHere = FILLED;
    const v = openPage();
    await screen.findByText("12 cards");
    press("Cards only");
    press("Yes, clear it");
    await waitFor(() => expect(v.inventoryChanged).toHaveBeenCalled());
    expect(posted[0].body).toBe('{"what":"cards"}');
    expect(reload).not.toHaveBeenCalled();
  });
});
