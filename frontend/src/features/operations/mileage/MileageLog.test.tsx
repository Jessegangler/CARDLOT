import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MileageLog } from "./MileageLog";
import type { Leg } from "./mileageLogic";

const saginaw: Leg = {
  id: "leg-1",
  date: "2026-11-02",
  driver: "jaren",
  category: "Card shop",
  event: "Saginaw card show",
  from: "Meeting place (Lucas's)",
  to: "Saginaw Civic Center",
  tenths: 324,
  milesSource: "Odometer",
  parkingCents: 500,
  tollsCents: 0,
  purpose: "Buying cards at the show",
  postedEntryId: null,
};

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

describe("MileageLog repeat trips", () => {
  beforeEach(() => {
    localStorage.setItem("cardlot_mileage_legs", JSON.stringify([saginaw]));
    render(<MileageLog v={{ me: "Jaren" }} />);
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("fills in the rest when from and to match an earlier trip", () => {
    type("To *", "saginaw civic center");
    expect(field("Miles *").value).toBe("32.4");
    expect(field("Miles from").value).toBe("Odometer");
    expect(field("Trip for").value).toBe("Card shop");
    expect(field("Event").value).toBe("Saginaw card show");
    expect(field("What it was for *").value).toBe("Buying cards at the show");
    expect(field("Parking").value).toBe("");
    expect(screen.getByText(/logged this trip before.*2026-11-02/)).toBeTruthy();
  });

  it("takes the filled-in miles away when the route changes to a new one", () => {
    type("To *", "Saginaw Civic Center");
    type("To *", "Saginaw Civic Center Annex");
    expect(field("Miles *").value).toBe("");
    expect(screen.queryByText(/logged this trip before/)).toBeNull();
  });

  it("keeps miles the user typed", () => {
    type("Miles *", "40");
    type("To *", "Saginaw Civic Center");
    expect(field("Miles *").value).toBe("40");
  });

  it("does not carry the last trip's miles to a different place after saving", () => {
    type("To *", "Saginaw Civic Center");
    fireEvent.click(screen.getByText("Save leg"));
    expect(field("Miles *").value).toBe("32.4");
    type("To *", "Flint card shop");
    expect(field("Miles *").value).toBe("");
  });

  it("fills in the whole trip from a saved route", () => {
    type("Miles *", "40");
    fireEvent.click(screen.getByRole("button", { name: /Saginaw Civic Center · 32.4 mi/ }));
    expect(field("Miles *").value).toBe("32.4");
    expect(field("What it was for *").value).toBe("Buying cards at the show");
  });
});
