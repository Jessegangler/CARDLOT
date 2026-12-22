import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { useClickAway } from "./useClickAway";
import { useEscapeToClose } from "./useEscape";

function Window({ close, closeList }: { close: () => void; closeList?: () => void }) {
  useEscapeToClose(close);
  useClickAway(closeList !== undefined, () => closeList?.());
  return <input aria-label="Price" />;
}
afterEach(cleanup);

const pressEscape = () => fireEvent.keyDown(document.body, { key: "Escape" });

test("Escape closes a window", () => {
  const close = vi.fn();
  render(<Window close={close} />);
  pressEscape();
  expect(close).toHaveBeenCalledTimes(1);
});

test("Escape leaves a window open once something was typed in it", () => {
  const close = vi.fn();
  render(<Window close={close} />);
  fireEvent.input(screen.getByLabelText("Price"), { target: { value: "5" } });
  pressEscape();
  expect(close).not.toHaveBeenCalled();
});

test("Escape closes only what was opened last", () => {
  const closeBelow = vi.fn();
  const closeAbove = vi.fn();
  const closeList = vi.fn();
  render(<Window close={closeBelow} />);
  const above = render(<Window close={closeAbove} />);
  above.rerender(<Window close={closeAbove} closeList={closeList} />);
  pressEscape();
  expect(closeList).toHaveBeenCalledTimes(1);
  above.rerender(<Window close={closeAbove} />);
  pressEscape();
  expect(closeAbove).toHaveBeenCalledTimes(1);
  above.unmount();
  pressEscape();
  expect(closeBelow).toHaveBeenCalledTimes(1);
});
