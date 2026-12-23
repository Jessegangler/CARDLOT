import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BackupsTab } from "./BackupsTab";

const CHECKED = {
  name: "cardlot-checked-20261221-170000.db",
  made_at: "2026-12-21T17:00:00Z",
  size_bytes: 5 * 1024 * 1024,
  passed_check: true,
  in_second_folder: true,
};
const OLD = { ...CHECKED, name: "cardlot-20261201-170000.db", passed_check: false, in_second_folder: false };

describe("Backups in Settings", () => {
  const say = vi.fn();
  let onServer: { second_folder: string | null; second_folder_found: boolean; backups: (typeof CHECKED)[] };
  let problems: string[];
  let answer: (() => Response) | null;

  beforeEach(() => {
    say.mockClear();
    onServer = { second_folder: null, second_folder_found: false, backups: [] };
    problems = [];
    answer = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init: RequestInit) => {
        if (answer) return answer();
        if (init.method !== "POST") return new Response(JSON.stringify(onServer));
        if (!problems.length) onServer = { ...onServer, backups: [CHECKED, ...onServer.backups] };
        return new Response(JSON.stringify({ ...onServer, problems }));
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("says plainly that every backup is on this PC, and makes one", async () => {
    render(<BackupsTab say={say} />);
    expect(await screen.findByText(/Every backup is on this one PC/)).toBeInTheDocument();
    expect(screen.getByText("No backups yet.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save a backup now" }));
    expect(await screen.findByText("✓ Passed")).toBeInTheDocument();
    expect(screen.getByText("5.0 MB")).toBeInTheDocument();
    expect(say).toHaveBeenCalledWith("Backed up.");
    expect(screen.getByText("Saved on this PC.")).toBeInTheDocument();
  });

  it("says what the button does and where the copy goes, without hovering (#256)", async () => {
    onServer = {
      ...onServer,
      second_folder: "G:\\My Drive\\CARDLOT-backups",
      second_folder_found: true,
      places: [{ name: "Google Drive", kind: "google_drive", path: "G:\\My Drive" }],
      second_copy_last_worked: new Date().toISOString(),
    } as typeof onServer;
    render(<BackupsTab say={say} />);
    expect(await screen.findByText(/Saves a copy of everything in CARDLOT/)).toHaveTextContent(
      "It goes on this PC and in Google Drive.",
    );
    expect(screen.getByText(/Last outside copy:/)).toBeInTheDocument();
    expect(screen.getByText(/not that Google or OneDrive uploaded it/)).toBeInTheDocument();
  });

  it("picks a second place found on the PC, and says it must be private (#256)", async () => {
    const drive = { name: "Drive E:", kind: "drive", path: "E:\\" };
    onServer = { ...onServer, can_choose_folder: true, places: [drive] } as typeof onServer;
    const asked: { path: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init: RequestInit) => {
        if (init.method === "PUT") {
          asked.push({ path, body: JSON.parse(String(init.body)) });
          onServer = { ...onServer, second_folder: "E:\\CARDLOT-backups", second_folder_found: true };
          return new Response(JSON.stringify({ ...onServer, problems: [] }));
        }
        return new Response(JSON.stringify(onServer));
      }),
    );
    render(<BackupsTab say={say} />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose a second place" }));
    expect(screen.getByText(/Keep it somewhere private/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Drive E:/ }));
    await waitFor(() => expect(asked).toEqual([{ path: "/api/backups/second-folder", body: { folder: "E:\\" } }]));
    expect(say).toHaveBeenCalledWith("The second copy now goes to Drive E:.");
  });

  it("downloads the one file with everything, and says how big it is (#256)", async () => {
    const zip = { name: "CARDLOT-backup-2026-12-22-080000.zip", size_bytes: 12 * 1024 * 1024, in_second_folder: false };
    onServer = { ...onServer, zips: [zip] } as typeof onServer;
    render(<BackupsTab say={say} />);
    expect(await screen.findByText("12.0 MB")).toBeInTheDocument();
    answer = () => new Response("Not found", { status: 404 });
    fireEvent.click(screen.getByRole("button", { name: `Download ${zip.name}` }));
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).toContain(`/api/backups/zips/${zip.name}/download`),
    );
  });

  it("shows which ones were checked and are in the second folder", async () => {
    onServer = { second_folder: "/synced/CARDLOT-backups", second_folder_found: true, backups: [CHECKED, OLD] };
    render(<BackupsTab say={say} />);
    expect(await screen.findByText(/copied to \/synced\/CARDLOT-backups/)).toBeInTheDocument();
    const [, checked, old] = screen.getAllByRole("row");
    expect(checked).toHaveTextContent("✓ Passed✓ Yes");
    expect(old).toHaveTextContent("Not checkedNo");
    expect(screen.queryByText(/on this one PC/)).not.toBeInTheDocument();
  });

  it("warns when the second folder is gone", async () => {
    onServer = { second_folder: "/synced/CARDLOT-backups", second_folder_found: false, backups: [CHECKED] };
    render(<BackupsTab say={say} />);
    expect(await screen.findByText(/second folder can't be found/)).toBeInTheDocument();
  });

  it("says why a backup failed", async () => {
    problems = ["The backup was not made: No space left on device."];
    render(<BackupsTab say={say} />);
    fireEvent.click(await screen.findByRole("button", { name: "Save a backup now" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No space left on device");
    expect(say).not.toHaveBeenCalled();
  });

  it("shows a partner the server's reason instead of the backups", async () => {
    const detail = "Only the approver can see, make and download backups.";
    answer = () => new Response(JSON.stringify({ detail }), { status: 403 });
    render(<BackupsTab say={say} />);
    await waitFor(() => expect(screen.getByText(detail)).toBeInTheDocument());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
