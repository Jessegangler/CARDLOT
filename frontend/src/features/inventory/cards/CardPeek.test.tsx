import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CardPeek, peekRow } from "./CardPeek";

/** jsdom has no layout, so each test says which element is under the mouse. */
function putUnderMouse(element: Element | null) {
  document.elementFromPoint = () => element;
}

function renderList() {
  render(
    <>
      <div {...peekRow({ title: "2025 Card One", sport: "Baseball" })}>first row</div>
      <div {...peekRow({ title: "2025 Card Two" })}>second row</div>
      <div>below the list</div>
      <CardPeek />
    </>,
  );
}

const moveOver = (text: string, pointerType = "mouse") =>
  fireEvent(
    screen.getByText(text),
    new PointerEvent("pointermove", { bubbles: true, clientX: 50, clientY: 50, pointerType }),
  );

/** A plain event, not fireEvent, so the picture has to be up to date without React's test helpers flushing it. */
const scrollPage = () => document.dispatchEvent(new Event("scroll"));

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, "elementFromPoint");
});

it("shows the card under the mouse, and nothing off the list", () => {
  renderList();
  expect(screen.queryByText("Card One")).toBeNull();
  moveOver("first row");
  expect(screen.getByText("Card One")).toBeInTheDocument();
  moveOver("below the list");
  expect(screen.queryByText("Card One")).toBeNull();
});

it("changes the picture on each scroll step while the mouse stays still", () => {
  renderList();
  moveOver("first row");
  putUnderMouse(screen.getByText("second row"));
  scrollPage();
  expect(screen.getByText("Card Two")).toBeInTheDocument();
  expect(screen.queryByText("Card One")).toBeNull();
  putUnderMouse(screen.getByText("below the list"));
  scrollPage();
  expect(screen.queryByText("Card Two")).toBeNull();
});

it("shows no picture on scroll after a tap or once the mouse has left the page", () => {
  renderList();
  putUnderMouse(screen.getByText("second row"));
  moveOver("first row", "touch");
  act(scrollPage);
  expect(screen.queryByText("Card Two")).toBeNull();
  moveOver("first row");
  fireEvent(document.documentElement, new PointerEvent("pointerleave"));
  act(scrollPage);
  expect(screen.queryByText("Card Two")).toBeNull();
});
