import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MileageLog } from "./MileageLog";
import type { Leg } from "./mileageLogic";

const YEAR = String(new Date().getFullYear());

const saginaw = {
  id: 1,
  trip_date: `${YEAR}-01-02`,
  driver: "jaren",
  category: "Card shop",
  event: "Saginaw card show",
  from_place: "Meeting place",
  to_place: "Saginaw Civic Center",
  miles: "32.4",
  miles_source: "Odometer",
  parking_cents: 500,
  tolls_cents: 0,
  purpose: "Buying cards at the show",
  show_key: "",
  entry_id: null as number | null,
};

let onServer: (typeof saginaw)[] = [];
let withoutDrive: { id: number; name: string; show_date: string; place: string }[] = [];
let sent: { path: string; method: string; body: Record<string, unknown> | null }[] = [];

beforeEach(() => {
  onServer = [{ ...saginaw }];
  withoutDrive = [];
  sent = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (method !== "GET") sent.push({ path, method, body });
    if (path.startsWith("/api/mileage/legs") && method === "POST") {
      const leg = { ...saginaw, ...body, id: onServer.length + 1, show_key: "", entry_id: body.entry_id ?? null };
      onServer.push(leg);
      return new Response(JSON.stringify(leg), { status: 201 });
    }
    if (path.startsWith("/api/mileage/legs") && method === "DELETE") return new Response('{"deleted":true}');
    if (path.startsWith("/api/mileage/legs")) {
      const year = path.split("year=")[1];
      return new Response(JSON.stringify(onServer.filter((leg) => leg.trip_date.startsWith(year))));
    }
    if (path.endsWith("/events/mileage")) {
      onServer = onServer.map((leg) => ({ ...leg, entry_id: 77 }));
      return new Response(JSON.stringify({ entry: { id: 77 } }));
    }
    if (path.endsWith("/no-drive")) withoutDrive = [];
    if (path.endsWith("/shows-without-drive")) return new Response(JSON.stringify(withoutDrive));
    if (path.startsWith("/api/mileage/shows/")) return new Response("[]");
    return new Response("{}");
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const open = async () => {
  render(<MileageLog v={{ me: "Jaren" }} />);
  await screen.findByRole("button", { name: /Saginaw Civic Center · 32.4 mi/ });
};

describe("MileageLog in January", () => {
  it("still lists last December until it is posted, and shows last year when asked", async () => {
    const last = String(Number(YEAR) - 1);
    onServer = [{ ...saginaw, trip_date: `${last}-12-30` }];
    await open();
    expect(screen.getByText(new RegExp(`December ${last}`))).toBeTruthy();
    expect(screen.getByText(`Business miles, ${YEAR}`).parentElement).toHaveTextContent("0 legs");
    fireEvent.change(field("Year"), { target: { value: last } });
    expect(screen.getByText(`Business miles, ${last}`).parentElement).toHaveTextContent("1 legs");
    expect(screen.getByRole("button", { name: `Download ${last} mileage log` })).toBeEnabled();
  });
});

describe("MileageLog repeat trips", () => {
  it("fills in the rest when from and to match an earlier trip", async () => {
    await open();
    type("To *", "saginaw civic center");
    expect(field("Miles *").value).toBe("32.4");
    expect(field("Miles from").value).toBe("Odometer");
    expect(field("Trip for").value).toBe("Card shop");
    expect(field("Event").value).toBe("Saginaw card show");
    expect(field("What it was for *").value).toBe("Buying cards at the show");
    expect(field("Parking").value).toBe("");
    expect(screen.getByText(new RegExp(`logged this trip before.*${YEAR}-01-02`))).toBeTruthy();
  });

  it("takes the filled-in miles away when the route changes to a new one", async () => {
    await open();
    type("To *", "Saginaw Civic Center");
    type("To *", "Saginaw Civic Center Annex");
    expect(field("Miles *").value).toBe("");
    expect(screen.queryByText(/logged this trip before/)).toBeNull();
  });

  it("keeps miles the user typed", async () => {
    await open();
    type("Miles *", "40");
    type("To *", "Saginaw Civic Center");
    expect(field("Miles *").value).toBe("40");
  });

  it("saves a leg on the server, and doesn't carry its miles to a different place", async () => {
    await open();
    type("To *", "Saginaw Civic Center");
    fireEvent.click(screen.getByText("Save leg"));
    await waitFor(() => expect(sent.map(({ method }) => method)).toEqual(["POST"]));
    expect(sent[0].body).toMatchObject({ to_place: "Saginaw Civic Center", miles: "32.4", driver: "jaren" });
    expect(await screen.findByText(/Saved. The way back/)).toBeTruthy();
    expect(field("Miles *").value).toBe("32.4");
    type("To *", "Flint card shop");
    expect(field("Miles *").value).toBe("");
  });

  it("fills in the whole trip from a saved route", async () => {
    await open();
    type("Miles *", "40");
    fireEvent.click(screen.getByRole("button", { name: /Saginaw Civic Center · 32.4 mi/ }));
    expect(field("Miles *").value).toBe("32.4");
    expect(field("What it was for *").value).toBe("Buying cards at the show");
  });
});

describe("MileageLog on the server (#76)", () => {
  it("posts a month with its legs, so none is paid twice", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Post to the books" }));
    await waitFor(() => expect(screen.getByText("Posted")).toBeTruthy());
    const posted = sent.find(({ path }) => path.endsWith("/events/mileage"))!;
    expect(posted.body).toMatchObject({ partner: "jaren", leg_ids: [1] });
  });

  it("brings legs kept in this browser over once, keeping a paid one paid, then forgets them here", async () => {
    const kept: Leg[] = [
      {
        id: "leg-9",
        date: `${YEAR}-02-03`,
        driver: "jaren",
        category: "Other",
        event: "",
        from: "TEST A",
        to: "TEST B",
        tenths: 105,
        milesSource: "Google Maps",
        parkingCents: 0,
        tollsCents: 0,
        purpose: "TEST errand",
        postedEntryId: 42,
      },
    ];
    localStorage.setItem("cardlot_mileage_legs", JSON.stringify(kept));
    await open();
    await waitFor(() => expect(sent.filter(({ method }) => method === "POST")).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ from_place: "TEST A", miles: "10.5", entry_id: 42 });
    expect(localStorage.getItem("cardlot_mileage_legs")).toBeNull();
  });

  it("reminds of a show without a drive, also before its month is posted, until there was no trip", async () => {
    withoutDrive = [{ id: 7, name: "TEST Novi show", show_date: `${YEAR}-01-20`, place: "TEST Hall" }];
    await open();
    expect(await screen.findByText(/No drive is logged yet for TEST Novi show/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Log the drive" }));
    fireEvent.click(await screen.findByRole("button", { name: "No trip to log" }));
    expect(await screen.findByText("There was no trip to log for TEST Novi show.")).toBeInTheDocument();
    expect(sent).toEqual([{ path: "/api/mileage/shows/7/no-drive", method: "PUT", body: { no_drive: true } }]);
    await waitFor(() => expect(screen.queryByText(/No drive is logged yet/)).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(sent[1].body).toEqual({ no_drive: false }));
  });
});
