import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SignedInPlaces } from "./SignedInPlaces";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("lists where you're signed in and signs out the others", async () => {
  const here = {
    id: 2,
    browser: "Chrome on Windows",
    address: "192.0.2.1",
    started_at: "2026-12-25T15:00:00",
    this_one: true,
  };
  let places = [here, { id: 1, browser: null, address: null, started_at: null, this_one: false }];
  const fetched = vi.fn(async (path: string) => {
    if (path === "/api/auth/sign-out-others") {
      places = [here];
      return new Response(JSON.stringify({ signed_out: 1 }));
    }
    return new Response(JSON.stringify(places));
  });
  vi.stubGlobal("fetch", fetched);
  const say = vi.fn();
  render(<SignedInPlaces say={say} />);

  expect(await screen.findByText("Unknown browser")).toBeInTheDocument();
  const button = screen.getByRole("button", { name: "Sign out everywhere else" });
  fireEvent.click(button);
  await waitFor(() => expect(say).toHaveBeenCalledWith("Signed out everywhere else."));
  expect(screen.queryByText("Unknown browser")).toBeNull();
  expect(button).toBeDisabled(); // only this browser is left
});
