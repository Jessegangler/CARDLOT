import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ClosingBanner } from "../../app/ClosingBanner";
import { CloseAccount } from "./CloseAccount";

const OPEN = { delete_on: null, backups_gone_on: null };
const CLOSED = { delete_on: "2027-01-25", backups_gone_on: "2027-02-08" };
const calls: { method: string; body: unknown }[] = [];

function server(closing: object, byEmail = true, refusal = "") {
  const answer = async (path: string, init?: RequestInit) => {
    if (path === "/api/health") return Response.json({ sign_in_by_email: byEmail });
    if (path !== "/api/businesses/closing") throw new Error(`Not in this test: ${path}`);
    if (init?.method === "GET") return Response.json(closing);
    calls.push({ method: init?.method ?? "", body: init?.body ? JSON.parse(String(init.body)) : null });
    return refusal ? Response.json({ detail: refusal }, { status: 400 }) : Response.json(CLOSED);
  };
  vi.stubGlobal("fetch", vi.fn(answer));
  vi.stubGlobal("location", { ...window.location, reload: vi.fn() });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  calls.length = 0;
});

it("says what happens, then asks for the password", async () => {
  server(OPEN);
  render(<CloseAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Close the account…" }));
  screen.getByText(/nobody can change anything/);
  const close = screen.getByRole("button", { name: "Close the account" });
  expect(close).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "TEST password" } });
  fireEvent.click(close);
  await waitFor(() => expect(window.location.reload).toHaveBeenCalled());
  expect(calls).toEqual([{ method: "POST", body: { current_password: "TEST password" } }]);
});

it("says why it was refused", async () => {
  server(OPEN, true, "TEST: only an owner");
  render(<CloseAccount />);
  fireEvent.click(await screen.findByRole("button", { name: "Close the account…" }));
  fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "x" } });
  fireEvent.click(screen.getByRole("button", { name: "Close the account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("TEST: only an owner");
  expect(window.location.reload).not.toHaveBeenCalled();
});

it("names the days once it closes, on every page too, and an owner can keep it", async () => {
  server(CLOSED);
  render(
    <>
      <ClosingBanner />
      <CloseAccount />
    </>,
  );
  expect(await screen.findByRole("note")).toHaveTextContent("This account closes on January 25, 2027");
  await screen.findByText(/logins is gone on February 8, 2027/);
  fireEvent.click(screen.getByRole("button", { name: "Keep the account" }));
  await waitFor(() => expect(window.location.reload).toHaveBeenCalled());
  expect(calls).toEqual([{ method: "DELETE", body: null }]);
});

it("isn't there on a PC", async () => {
  server(OPEN, false);
  const { container } = render(
    <>
      <ClosingBanner />
      <CloseAccount />
    </>,
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(container).toBeEmptyDOMElement();
});
