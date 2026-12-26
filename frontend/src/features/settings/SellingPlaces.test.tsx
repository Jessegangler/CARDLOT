import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setPlaces, type SellingPlace } from "../../lib/places";
import { setCollectsSalesTax } from "../../lib/salesTax";
import * as businessApi from "./businessApi";
import { SellingPlaces } from "./SellingPlaces";

const SITE: SellingPlace = {
  id: 3,
  channel: "place:3",
  name: "TEST website",
  active: true,
  payment_method: "paypal",
  collects_tax: false,
  fee: { percent: "3", fixed_cents: 30 },
};

beforeEach(() => {
  setPlaces([SITE]);
  vi.spyOn(businessApi, "savePlace").mockResolvedValue({} as businessApi.Business);
  vi.spyOn(businessApi, "showPlace").mockResolvedValue({} as businessApi.Business);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setPlaces(undefined);
  setCollectsSalesTax(undefined);
});

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("adds a place only once someone said who collects the sales tax there", async () => {
  const say = vi.fn();
  render(<SellingPlaces say={say} reload={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Add a place" }));
  type("Name *", "Facebook");
  type("It pays into *", "bank");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save the place" });
  expect(save.disabled).toBe(true);
  type(/Who collects the sales tax/, "us");
  fireEvent.click(save);
  await waitFor(() => expect(say).toHaveBeenCalledWith("Facebook is saved."));
  expect(businessApi.savePlace).toHaveBeenCalledWith(null, {
    name: "Facebook",
    payment_method: "bank",
    collects_tax: false,
    fee: { percent: "0", fixed_cents: 0 },
  });
});

it("doesn't mention sales tax to a business that collects none, and shows what each place keeps", async () => {
  setCollectsSalesTax(false);
  render(<SellingPlaces say={vi.fn()} reload={vi.fn()} />);
  screen.getByText(/keeps 3% \+ \$0\.30, pays into PayPal/);
  fireEvent.click(screen.getByRole("button", { name: "Change TEST website" }));
  expect(screen.queryByLabelText(/sales tax/)).toBeNull();
  type("And for each sale", "0.45");
  fireEvent.click(screen.getByRole("button", { name: "Save the place" }));
  await waitFor(() => expect(businessApi.savePlace).toHaveBeenCalled());
  expect(vi.mocked(businessApi.savePlace).mock.calls[0]).toMatchObject([3, { fee: { percent: "3", fixed_cents: 45 } }]);
});

it("takes a place off the list", async () => {
  render(<SellingPlaces say={vi.fn()} reload={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Take off TEST website" }));
  await waitFor(() => expect(businessApi.showPlace).toHaveBeenCalledWith(3, false));
});
