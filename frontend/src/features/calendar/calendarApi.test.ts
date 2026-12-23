import { describe, expect, it } from "vitest";
import { fromServer, toServer, type ServerEvent } from "./calendarApi";
import { BLANK_FORM, type CalendarEvent } from "./events";

const show: CalendarEvent = {
  ...BLANK_FORM,
  title: " TEST card show ",
  type: "show",
  start: 20261205,
  time: "09:00",
  end: "15:00",
  rep: "weekly",
  days: [6],
  stop: "count",
  stopCount: "3",
  location: "TEST hall",
  reminders: [{ username: "", minutes_before: 60 }],
};

describe("calendar events on the server", () => {
  it("turns the screen's event into the server's fields", () => {
    expect(toServer(show)).toEqual({
      title: "TEST card show",
      type: "show",
      start_date: "2026-12-05",
      start_time: "09:00",
      end_time: "15:00",
      all_day: false,
      repeat: "weekly",
      weekdays: [6],
      stop: "count",
      stop_date: null,
      stop_count: 3,
      location: "TEST hall",
      notes: "",
      reminders: [{ username: "", minutes_before: 60 }],
    });
  });

  it("sends a time typed as people type it", () => {
    const typed = toServer({ ...show, time: "7:00 PM", end: "11pm" });
    expect([typed.start_time, typed.end_time]).toEqual(["19:00", "23:00"]);
  });

  it("drops what doesn't apply: times for all day, weekdays and stops for a one-off", () => {
    const once = toServer({ ...show, rep: "none", allDay: true });
    expect([once.start_time, once.weekdays, once.stop, once.stop_count]).toEqual(["", [], "never", null]);
  });

  it("gives back the same event", () => {
    const row: ServerEvent = { ...toServer(show), id: 4 };
    expect(fromServer(row)).toEqual({
      ...show,
      title: "TEST card show",
      time: "9:00 AM",
      end: "3:00 PM",
      id: 4,
    });
  });
});
