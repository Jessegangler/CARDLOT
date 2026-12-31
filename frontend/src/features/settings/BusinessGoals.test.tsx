import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as performanceApi from "../performance/performanceApi";
import * as periodGoals from "../performance/periodGoals";
import { BusinessGoals } from "./BusinessGoals";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows a goal to the roles picked, and to everyone again", async () => {
  const roles = [
    { key: "accountant", own_name: null },
    { key: "3", own_name: "TEST buyer" },
  ];
  let seenBy: performanceApi.GoalAudiences = { roles, audiences: {} };
  vi.spyOn(periodGoals, "loadPeriodGoals").mockResolvedValue({ sales: null, profit: 5000 } as performanceApi.Goals);
  vi.spyOn(performanceApi, "loadGoalAudiences").mockImplementation(async () => seenBy);
  const save = vi.spyOn(performanceApi, "saveGoalAudience").mockImplementation(async (metric, picked) => {
    seenBy = { roles, audiences: picked ? { [metric]: picked } : {} };
    return seenBy;
  });
  render(<BusinessGoals />);
  const choice = async (name: string) =>
    within(await screen.findByRole("group", { name: "Who sees net profit each month" })).getByRole("button", { name });
  const isOn = (name: string) =>
    waitFor(async () => expect(await choice(name)).toHaveAttribute("aria-pressed", "true"));

  await isOn("Everyone who sees profit");
  fireEvent.click(await choice("TEST buyer"));
  await isOn("TEST buyer");
  expect(save).toHaveBeenLastCalledWith("profit", ["3"], "month");

  fireEvent.click(await choice("TEST buyer"));
  expect(await screen.findByText("Only people who may change goals see this one.")).toBeInTheDocument();
  expect(save).toHaveBeenLastCalledWith("profit", [], "month");

  await waitFor(async () => expect(await choice("Everyone who sees profit")).toBeEnabled());
  fireEvent.click(await choice("Everyone who sees profit"));
  await isOn("Everyone who sees profit");
  expect(save).toHaveBeenLastCalledWith("profit", null, "month");
});
