import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { CHART_NOT_SET_UP } from "./apiClient";
import { ErrorText } from "./ErrorText";
import { CHART_OF_ACCOUNTS, GO_EVENT } from "./goTo";

afterEach(cleanup);

test("the chart-of-accounts message comes with a button to the Chart of accounts (#199)", () => {
  const followed = vi.fn();
  const follow = (event: Event) => followed((event as CustomEvent).detail);
  window.addEventListener(GO_EVENT, follow);
  render(<ErrorText text={CHART_NOT_SET_UP} />);
  fireEvent.click(screen.getByRole("button", { name: "Open Chart of accounts" }));
  window.removeEventListener(GO_EVENT, follow);
  expect(followed).toHaveBeenCalledWith(CHART_OF_ACCOUNTS);
});

test("any other message is only words", () => {
  render(<ErrorText text="TEST something went wrong" />);
  expect(screen.getByText("TEST something went wrong")).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
});
