import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarShowButtons, type ShowOnCalendar } from "./CalendarShowButtons";

const show = (part: Partial<ShowOnCalendar>): ShowOnCalendar => ({
  type: "show",
  day: "2020-01-04",
  id: null,
  state: "planned",
  open: vi.fn(() => Promise.resolve()),
  ...part,
});

describe("a card show on the calendar", () => {
  afterEach(cleanup);

  it("starts on its day, and asks first when it is early", async () => {
    const today = show({});
    const { unmount } = render(<CalendarShowButtons show={today} viewer="TEST" />);
    fireEvent.click(screen.getByRole("button", { name: "Start this show" }));
    await waitFor(() => expect(today.open).toHaveBeenCalled());
    unmount();

    const later = show({ day: "2999-01-05" });
    render(<CalendarShowButtons show={later} viewer="TEST" />);
    fireEvent.click(screen.getByRole("button", { name: "Start this show" }));
    expect(later.open).not.toHaveBeenCalled();
    expect(screen.getByText(/Start it early\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes, start it" }));
    await waitFor(() => expect(later.open).toHaveBeenCalled());
  });

  it("goes to a show that is on", () => {
    render(<CalendarShowButtons show={show({ id: 3, state: "open" })} viewer="TEST" />);
    expect(screen.getByRole("button", { name: "Go to the show" })).toBeInTheDocument();
  });
});
