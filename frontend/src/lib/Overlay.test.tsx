import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Overlay } from "./Overlay";

// jsdom lays nothing out, so everything looks hidden to it.
beforeEach(() => {
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open ? (
        <Overlay label="Sell to a buyer">
          <input aria-label="Buyer" />
          <button onClick={() => setOpen(false)}>Close</button>
        </Overlay>
      ) : null}
    </>
  );
}

test("the window takes the keyboard, keeps it while open, and gives it back", () => {
  render(<Page />);
  const opener = screen.getByRole("button", { name: "Open" });
  opener.focus();
  fireEvent.click(opener);
  expect(screen.getByRole("dialog", { name: "Sell to a buyer" })).toHaveFocus();

  const [first, last] = [screen.getByLabelText("Buyer"), screen.getByRole("button", { name: "Close" })];
  fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "Tab" });
  expect(first).toHaveFocus();

  fireEvent.click(last);
  expect(opener).toHaveFocus();
});
