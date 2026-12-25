import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PageMenu } from "./PageMenu";

afterEach(cleanup);

const pages = [
  { key: "all", label: "All events" },
  { key: "shows", label: "Card shows" },
];

test("the menu says which page is open, and goes to another", () => {
  const goTo = vi.fn();
  render(<PageMenu title="Events" pages={pages} open="shows" goTo={goTo} />);
  expect(screen.getByRole("navigation", { name: "Events" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Card shows" })).toHaveAttribute("aria-current", "page");
  const other = screen.getByRole("button", { name: "All events" });
  expect(other).not.toHaveAttribute("aria-current");
  other.click();
  expect(goTo).toHaveBeenCalledWith("all");
});

test("on a phone the open page's button is slid into the middle of the row", () => {
  const sizes = { offsetLeft: 500, offsetWidth: 100, clientWidth: 390 };
  const spies = [
    vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockReturnValue(sizes.offsetLeft),
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(sizes.offsetWidth),
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(sizes.clientWidth),
  ];
  render(<PageMenu title="Events" pages={pages} open="shows" goTo={() => {}} />);
  expect(screen.getByRole("button", { name: "Card shows" }).parentElement!.scrollLeft).toBe(355);
  spies.forEach((spy) => spy.mockRestore());
});
