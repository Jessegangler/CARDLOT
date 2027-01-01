import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GO_EVENT } from "./goTo";
import { NotConnected } from "./NotConnected";
import { setPermissions } from "./whoIsIn";

describe("Not connected yet (#211)", () => {
  afterEach(() => {
    cleanup();
    setPermissions(undefined);
    vi.restoreAllMocks();
  });

  it("opens the guide of each service that is missing, or says who can connect it", () => {
    const went = vi.fn();
    window.addEventListener(GO_EVENT, (event) => went((event as CustomEvent).detail));
    const note = <NotConnected kind="connect" what="TEST figures will show here." needs={["ebay", "whatnot"]} />;
    render(note);
    expect(screen.getByRole("note")).toHaveTextContent("You're not connected to eBay and Whatnot yet.");
    fireEvent.click(screen.getByRole("button", { name: "Connect Whatnot" }));
    expect(went).toHaveBeenLastCalledWith({ screen: "settings", settings: "connections", connect: "whatnot" });
    cleanup();
    setPermissions(["see_books"]);
    render(note);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent("Ask the owner to connect eBay and Whatnot.");
  });

  it("says what is still to be built, without a link only we can open (#452)", () => {
    render(<NotConnected kind="build" what="TEST to-dos will show here." />);
    expect(screen.getByRole("note")).toHaveTextContent("Still to be built. TEST to-dos will show here.");
    expect(screen.queryByRole("link")).toBeNull();
  });
});
