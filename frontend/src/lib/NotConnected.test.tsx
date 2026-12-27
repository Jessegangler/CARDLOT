import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONNECT, CONNECTION_NAMES } from "./connections";
import { GO_EVENT } from "./goTo";
import { NotConnected } from "./NotConnected";

describe("Not connected yet (#211)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("opens Settings › Connections from anywhere in the note, with a click or the keyboard", () => {
    const went = vi.fn();
    window.addEventListener(GO_EVENT, (event) => went((event as CustomEvent).detail));
    render(<NotConnected kind="connect" what="TEST figures will show here." needs={["whatnot"]} />);
    fireEvent.click(screen.getByText(/TEST figures/));
    fireEvent.keyDown(screen.getByRole("link"), { key: "Enter" });
    expect(went).toHaveBeenCalledTimes(2);
    expect(went).toHaveBeenLastCalledWith({ screen: "settings", settings: "connections" });
  });

  it("opens the plan of something still to be built", () => {
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<NotConnected kind="build" what="TEST to-dos will show here." plan={149} />);
    fireEvent.click(screen.getByRole("link"));
    expect(opened).toHaveBeenCalledWith("https://github.com/Jessegangler/CARDLOT/issues/149", "_blank", "noreferrer");
  });

  it("has a place to go in every note on the site, so none is a dead end", () => {
    const sources = import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true });
    const notes = Object.entries(sources)
      .filter(([file]) => !file.includes(".test."))
      .flatMap(([file, code]) => (code.match(/<NotConnected\b[\s\S]*?\/>/g) ?? []).map((note) => ({ file, note })));
    expect(notes.length).toBeGreaterThan(5); // the search works; each note that gets built leaves
    const goesTo = (note: string) => (note.includes('kind="connect"') ? /\bneeds=\{/ : /\bplan=\{\d+\}/);
    expect(notes.filter(({ note }) => !goesTo(note).test(note))).toEqual([]);
  });

  it("has a place to go for every connection, so no note is a dead end", () => {
    for (const key of Object.keys(CONNECT) as (keyof typeof CONNECT)[]) {
      expect(CONNECT[key].how).not.toBe("");
      expect(CONNECTION_NAMES[key].name).not.toBe("");
    }
  });
});
