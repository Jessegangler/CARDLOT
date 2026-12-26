import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setPermissions } from "../../lib/whoIsIn";
import { LetSupportIn } from "./LetSupportIn";
import { SupportBanner } from "./SupportBanner";

const UNTIL = "2026-12-27T20:05:00+00:00";
let now: object;

beforeEach(() => {
  now = { can_be_let_in: true, until: null, is_support: false };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, asked?: { method?: string }) => {
      if (asked?.method === "POST") now = { ...now, until: UNTIL };
      if (asked?.method === "DELETE") now = { ...now, until: null };
      return Response.json(now);
    }),
  );
});
afterEach(() => {
  cleanup();
  setPermissions(undefined);
  vi.unstubAllGlobals();
});

it("shows the line right after the owner lets support in, until they stop it", async () => {
  render(
    <>
      <SupportBanner />
      <LetSupportIn />
    </>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /for 24 hours/ }));
  expect(await screen.findByRole("note")).toHaveTextContent(/support can look at this business until .*Dec 27/);
  fireEvent.click(screen.getByRole("button", { name: "Stop now" }));
  await vi.waitFor(() => expect(screen.queryByRole("note")).toBeNull());
});

it("shows it to everyone, but only an owner can stop it", async () => {
  setPermissions(["own"]);
  now = { can_be_let_in: true, until: UNTIL, is_support: false };
  render(<SupportBanner />);
  expect(await screen.findByRole("note")).toHaveTextContent("can't change anything");
  expect(screen.queryByRole("button")).toBeNull();
});

it("tells support itself that they are only looking", async () => {
  now = { can_be_let_in: true, until: UNTIL, is_support: true };
  render(<SupportBanner />);
  expect(await screen.findByRole("note")).toHaveTextContent("You are looking along as CARDLOT support");
});

it("isn't there on your own computer", async () => {
  now = { can_be_let_in: false, until: null, is_support: false };
  const { container } = render(<LetSupportIn />);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
