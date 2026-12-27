import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as businessApi from "./businessApi";
import { TaxChanges } from "./TaxChanges";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("saves a change from a later day, and takes one back", async () => {
  const saved = {} as businessApi.Business;
  const save = vi.spyOn(businessApi, "saveTaxChange").mockResolvedValue(saved);
  const remove = vi.spyOn(businessApi, "removeTaxChange").mockResolvedValue(saved);
  const reload = vi.fn();
  render(
    <TaxChanges changes={[{ from_day: "2027-01-01", treatment: "s_corporation" }]} say={vi.fn()} reload={reload} />,
  );
  expect(screen.getByText("As an S corporation (Form 1120-S)")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /another way/ }));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2028-01-01" } });
  fireEvent.change(screen.getByLabelText(/from then on/), { target: { value: "c_corporation" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith({ from_day: "2028-01-01", treatment: "c_corporation" }));
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith("2027-01-01"));
});
