// Performance › What each owner gets (#430). All names and amounts are made up.

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setFirstMonth } from "../../lib/businessYear";
import { setPermissions, setSeeingAs } from "../../lib/whoIsIn";
import { OwnersPage } from "./OwnersPage";
import * as api from "./ownersMoneyApi";
import { linesToRead, minutesOf, periodWith, rateOf, whatWasKept } from "./ownersMoneyLogic";
import type { PageProps } from "./page";

const NOTHING: api.ProfitLines = {
  sales_cents: 0,
  card_cost_cents: 0,
  fees_cents: 0,
  shipping_cents: 0,
  other_costs_cents: 0,
  other_income_cents: 0,
  kept_cents: 0,
};
const LINES = { ...NOTHING, sales_cents: 100000, card_cost_cents: 40000, fees_cents: 13000, kept_cents: 47000 };
const owner = (owner_id: number, name: string, share_cents: number): api.OwnerMoney => ({
  owner_id,
  name,
  share: "50%",
  share_cents,
  taken_out_cents: 1000,
  paid_back_cents: 0,
  put_in_cents: 0,
  still_theirs_cents: 90000,
  is_theirs: false,
  tax_rate: null,
  tax_cents: null,
  minutes: null,
});
const SHOWN: api.OwnersMoney = {
  lines: LINES,
  owners: [owner(1, "TEST Ann", 23500), owner(2, "TEST Bo", 23501)],
  drafts: 0,
  nobodys_cents: 0,
  paid_back_to_unknown_cents: 0,
  note: "",
  only_own: false,
  sees_everyone: true,
  log_hours: false,
  cash: { money_cents: 9000, sales_tax_cents: 500, owed_to_owners_cents: 0, bills_cents: 0, could_pay_out_cents: 8500 },
};

function open(shown: api.OwnersMoney) {
  const load = vi.spyOn(api, "loadOwnersMoney").mockResolvedValue(shown);
  render(<OwnersPage {...({ openBooks: vi.fn() } as unknown as PageProps)} />);
  return load;
}

describe("what each owner gets", () => {
  afterEach(() => {
    cleanup();
    setPermissions(undefined);
    setSeeingAs("");
    setFirstMonth(1);
    vi.restoreAllMocks();
  });

  it("reads from sales to each owner, and tries a pay-out without booking it", async () => {
    open(SHOWN);
    expect(await screen.findByText(/the business kept \$470\.00\./)).toBeInTheDocument();
    const share = screen.getByRole("row", { name: /^Share of what was kept/ });
    expect(
      within(share)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["$235.00", "$235.01"]);
    expect(screen.getByRole("row", { name: "Could be paid out today $85.00" })).toBeInTheDocument();

    const paid = { amount_cents: 9000, owners: [[1, "TEST Ann", 4500]], left_cents: 0, too_much: true } as api.PayOut;
    const tried = vi.spyOn(api, "tryPayOut").mockResolvedValue(paid);
    fireEvent.change(screen.getByLabelText("What if we paid out"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Try it" }));
    expect(await screen.findByText(/more than could be paid out today.*Nothing is booked/)).toBeInTheDocument();
    expect(tried).toHaveBeenCalledWith(9000);
  });

  it("asks for the quarter and the business year", async () => {
    setFirstMonth(7);
    expect(periodWith("quarter", "2027-02")).toEqual({
      from: "2027-01-01",
      to: "2027-03-31",
      label: "Jan to Mar 2027",
    });
    expect(periodWith("quarter", "2026-12")).toMatchObject({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodWith("year", "2027-02")).toEqual({ from: "2026-07-01", to: "2027-06-30", label: "2026" });
    const load = open(SHOWN);
    await screen.findByText(/the business kept \$/);
    fireEvent.click(screen.getByRole("button", { name: "Year" }));
    await waitFor(() => expect(load.mock.lastCall?.[0]).toMatch(/-07-01$/));
  });

  it("says a loss and an empty month in words", () => {
    expect(whatWasKept({ ...LINES, kept_cents: -500 }, "May 2026", false)).toBe("In May 2026 the business lost $5.00.");
    expect(whatWasKept(NOTHING, "May 2026", true)).toBe("So far in May 2026 nothing was sold and nothing was spent.");
    expect(linesToRead(NOTHING)).toEqual([{ label: "Sales", cents: 0 }]);
  });

  it("has a tax line only with a rate, and hours only when they are on", async () => {
    vi.spyOn(api, "loadHours").mockResolvedValue([{ id: 5, day: "2026-12-01", minutes: 90 }]);
    const rate = vi.spyOn(api, "saveTaxRate").mockResolvedValue(null);
    const added = vi.spyOn(api, "addHours").mockResolvedValue({ id: 6, day: "2026-12-02", minutes: 90 });
    const pdf = vi.spyOn(api, "downloadOwnerPage").mockResolvedValue();
    open(SHOWN);
    await screen.findByText(/the business kept \$/);
    expect(screen.queryByRole("row", { name: /Income tax/ })).toBeNull();
    expect(screen.queryByRole("row", { name: /Profit per hour/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "PDF for TEST Bo" }));
    expect(pdf).toHaveBeenCalledWith(2, expect.stringMatching(/-01$/), expect.any(String));
    cleanup();

    const ann = { ...SHOWN.owners[0], is_theirs: true, tax_rate: 2400, tax_cents: 5640, minutes: 120 };
    open({ ...SHOWN, owners: [ann, SHOWN.owners[1]], log_hours: true });
    expect(await screen.findByRole("row", { name: /^Income tax.*−\$56\.40/ })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /^Profit per hour \$117\.50/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your income tax rate, in %"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rate).toHaveBeenCalledWith(1, null));
    fireEvent.change(screen.getByLabelText("Hours"), { target: { value: "1:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Add hours" }));
    await waitFor(() => expect(added).toHaveBeenCalledWith(1, expect.any(String), 90));
  });

  it("reads rates and hours as people type them", () => {
    expect(["24", "24.5%", "", "0", "100", "abc"].map(rateOf)).toEqual([2400, 2450, null, ...Array(3).fill(undefined)]);
    expect(["1.5", "1:30", "", "25", "0"].map(minutesOf)).toEqual([90, 90, null, null, null]);
  });

  it("says why it shows nothing while someone looks as another person, and asks for nothing", async () => {
    setSeeingAs("TEST Ann");
    const load = open(SHOWN);
    expect(screen.getByText(/TEST Ann can open this page/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("lets only who sets up the business say who sees it", async () => {
    const save = vi.spyOn(api, "saveWhoSees").mockResolvedValue({ only_own: true });
    open(SHOWN);
    fireEvent.click(await screen.findByLabelText(/Each owner sees only their own figures/));
    await waitFor(() => expect(save).toHaveBeenCalledWith(true));
    cleanup();

    setPermissions(["see_cost", "see_owners"]);
    open({ ...SHOWN, owners: [SHOWN.owners[0]], sees_everyone: false, only_own: true });
    expect(await screen.findByText("Yours")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Each owner sees only/)).toBeNull();
  });
});
