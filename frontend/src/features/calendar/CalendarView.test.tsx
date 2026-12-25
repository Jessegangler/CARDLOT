import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CalendarView } from "./CalendarView";

afterEach(cleanup);

test("a day can be picked with the keyboard, and says what is on it", () => {
  const pick = vi.fn();
  const day = { n: "9", cls: "cal-day picked", aria: "December 9, TEST show", ev: [], pick };
  const empty = { n: "", cls: "cal-day-empty", aria: "", ev: [], pick: vi.fn() };
  render(<CalendarView v={{ vMonth: true, cells: [empty, day] }} />);
  const button = screen.getByRole("button", { name: "December 9, TEST show" });
  expect(button).toHaveAttribute("aria-pressed", "true");
  fireEvent.keyDown(button, { key: "Enter" });
  fireEvent.keyDown(button, { key: " " });
  fireEvent.keyDown(button, { key: "a" });
  expect(pick).toHaveBeenCalledTimes(2);
});
