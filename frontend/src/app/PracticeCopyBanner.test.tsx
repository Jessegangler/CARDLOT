import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { PracticeCopyBanner } from "./PracticeCopyBanner";

function health(practiceCopy: boolean): Response {
  return new Response(JSON.stringify({ status: "ok", practice_copy: practiceCopy }));
}

describe("PracticeCopyBanner", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.title = "";
  });

  it("marks the page and the browser tab in the practice copy", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(health(true)));
    render(<PracticeCopyBanner />);
    expect(await screen.findByRole("note")).toHaveTextContent("Practice copy");
    // The tab is named just after the note is on the page, so a busy computer can look too early.
    await waitFor(() => expect(document.title).toContain("Practice copy"));
  });

  it("asks again when the server is not answering yet", async () => {
    const fetchMock = vi.fn().mockResolvedValue(health(true));
    fetchMock.mockResolvedValueOnce(new Response("", { status: 502 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<PracticeCopyBanner />);
    expect(await screen.findByRole("note", {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it("shows nothing in the real copy", async () => {
    const fetchMock = vi.fn().mockResolvedValue(health(false));
    vi.stubGlobal("fetch", fetchMock);
    render(<PracticeCopyBanner />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});
