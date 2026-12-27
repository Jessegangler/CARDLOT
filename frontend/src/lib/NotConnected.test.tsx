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

  it("says what is still to be built, without a link only we can open (#452)", () => {
    render(<NotConnected kind="build" what="TEST to-dos will show here." />);
    expect(screen.getByRole("note")).toHaveTextContent("Still to be built. TEST to-dos will show here.");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("has a place to go for every connection, so no note is a dead end", () => {
    for (const key of Object.keys(CONNECT) as (keyof typeof CONNECT)[]) {
      expect(CONNECT[key].how).not.toBe("");
      expect(CONNECTION_NAMES[key].name).not.toBe("");
    }
  });
});
