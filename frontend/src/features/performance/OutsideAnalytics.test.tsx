import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OutsideAnalytics } from "./OutsideAnalytics";

const answer = (more: object) => ({ state: "ready", error: "", figures: {}, show_title: "", show_date: "", ...more });
const box = async (label: string) => (await screen.findByText(label)).parentElement!;

describe("outside analytics", () => {
  const open = (answers: Record<string, object>) => {
    vi.stubGlobal("fetch", async (path: string) => {
      const source = path.split("/").at(-1)!;
      return new Response(JSON.stringify(answers[source] ?? answer({ state: "not_connected" })));
    });
    render(<OutsideAnalytics openBooks={vi.fn()} />);
  };
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("shows the figures of what is connected", async () => {
    open({
      ebay: answer({ figures: { impressions: 1500, click_through_percent: 1.5 } }),
      whatnot: answer({
        figures: { viewers: 412 },
        show_title: "TEST show",
        show_date: "2026-12-14T17:00:00Z",
      }),
      youtube: answer({ figures: { views: 2590, subscribers: null } }),
    });
    await screen.findByText("1,500");
    expect(await box("eBay · Click-through")).toHaveTextContent("1.5%");
    expect(await box("Whatnot · Viewers, last show")).toHaveTextContent("412");
    expect(await box("Whatnot · Viewers, last show")).toHaveTextContent("TEST show · Dec 14");
    expect(await box("YouTube · Subscribers")).toHaveTextContent("—hidden in the channel's settings");
  });

  it("has one Whatnot box, and says what is not connected or did not load", async () => {
    open({ youtube: answer({ state: "error", error: "YouTube refused: API key not valid." }) });
    expect(await screen.findByText(/Figures from Whatnot will show here/)).toBeInTheDocument();
    expect(screen.getByText(/Figures from eBay will show here/)).toBeInTheDocument();
    // Each note opens Settings › Connections, eBay's and Whatnot's alike (#211).
    expect(screen.getAllByRole("link", { name: /Open Connections/ })).toHaveLength(2);
    expect(await screen.findAllByText("Could not load from YouTube")).toHaveLength(2);
    expect(screen.getAllByText("YouTube refused: API key not valid.")).toHaveLength(2);
    expect(screen.queryByText(/Avg viewers|Followers/)).toBeNull();
  });

  it("updates by itself while the page stays open", async () => {
    vi.useFakeTimers();
    const answers = { youtube: answer({ figures: { views: 100, subscribers: 5 } }) };
    open(answers);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("100")).toBeInTheDocument();
    answers.youtube = answer({ figures: { views: 250, subscribers: 5 } });
    await act(() => vi.advanceTimersByTimeAsync(5 * 60 * 1000));
    expect(screen.getByText("250")).toBeInTheDocument();
  });
});
