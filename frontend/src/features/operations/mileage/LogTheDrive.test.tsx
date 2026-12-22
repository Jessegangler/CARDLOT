import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LogTheDrive } from "./LogTheDrive";

const show = { id: 7, name: "TEST Novi show", show_date: "2026-12-20", place: "TEST Hall" };
const leg = (id: number, from_place: string, to_place: string, miles: string) => ({
  id,
  trip_date: "2026-10-04",
  driver: "lucas",
  category: "Card show",
  event: "TEST earlier show",
  from_place,
  to_place,
  miles,
  miles_source: "Odometer",
  parking_cents: 900,
  tolls_cents: 0,
  purpose: "TEST purpose",
  entry_id: null,
});
let sent: Record<string, unknown>[][] = [];
let logged: unknown[] = [];

beforeEach(() => {
  sent = [];
  logged = [];
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (options?.method === "POST") {
      sent.push(JSON.parse(String(options.body)));
      logged = [leg(3, "TEST Spot", "TEST Hall", "30.0")];
    }
    if (path.endsWith("/shows-without-drive")) return new Response(JSON.stringify(logged.length ? [] : [show]));
    if (path.includes("/shows/7/legs")) return new Response(JSON.stringify(logged));
    const known = [leg(1, "TEST Spot", "TEST Hall", "30.0"), leg(2, "TEST Hall", "TEST Spot", "31.5")];
    return new Response(JSON.stringify(path.includes("year=2026") ? known : []));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const row = (name: RegExp) => within(screen.getByRole("group", { name }));

it("logs a known route both ways after two clicks and Save", async () => {
  render(<LogTheDrive show={show} />);
  fireEvent.click(await screen.findByRole("button", { name: "Jaren" }));
  // Only places a day started from, so not the hall.
  expect(screen.queryByRole("button", { name: "TEST Hall" })).toBeNull();
  press("TEST Spot");
  expect(row(/TEST Spot → TEST Hall/).getByLabelText("parking")).toHaveValue("");
  press("Save the drive");
  expect(await screen.findByText("The drive is in the Mileage log")).toBeInTheDocument();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject([
    { trip_date: "2026-12-20", driver: "jaren", event: show.name, from_place: "TEST Spot", miles: "30.0" },
    { from_place: "TEST Hall", to_place: "TEST Spot", miles: "31.5", purpose: "TEST purpose", parking_cents: 0 },
  ]);
  expect(screen.getByRole("button", { name: "Add another driver" })).toBeInTheDocument();
});

it("asks the miles of a new route once, never guesses them, and leaves out a way we didn't drive", async () => {
  render(<LogTheDrive show={show} />);
  fireEvent.click(await screen.findByRole("button", { name: "Lucas" }));
  fireEvent.change(screen.getByLabelText("Another place"), { target: { value: "TEST Home" } });
  expect(screen.getByText(/The log starts at the meeting place/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open Google Maps" })).toHaveAttribute(
    "href",
    "https://www.google.com/maps/dir/?api=1&origin=TEST+Home&destination=TEST+Hall",
  );
  expect(screen.getByRole("button", { name: "Save the drive" })).toBeDisabled();
  fireEvent.change(row(/TEST Home → TEST Hall/).getByLabelText("miles"), { target: { value: "12.5" } });
  expect(row(/TEST Hall → TEST Home/).getByLabelText("miles")).toHaveValue("12.5");
  press("Another day");
  fireEvent.click(row(/Dec 20, TEST Hall → TEST Home/).getByRole("checkbox"));
  press("Save the drive");
  await screen.findByText("The drive is in the Mileage log");
  expect(sent[0].map((each) => [each.trip_date, each.from_place, each.miles])).toEqual([
    ["2026-12-20", "TEST Home", "12.5"],
    ["2026-12-21", "TEST Home", "12.5"],
    ["2026-12-21", "TEST Hall", "12.5"],
  ]);
});

it("can wait until later", async () => {
  render(<LogTheDrive show={show} />);
  fireEvent.click(await screen.findByRole("button", { name: "Later" }));
  expect(screen.queryByRole("button", { name: "Save the drive" })).toBeNull();
  expect(screen.getByRole("button", { name: "Log the drive" })).toBeInTheDocument();
});
