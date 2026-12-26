import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignIn } from "../inventory/saboSeller/EbaySetup";

const asked: { url: string; body: unknown }[] = [];

beforeEach(() => {
  vi.resetModules(); // the page finishes a sign-in only once
  asked.length = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    asked.push({ url, body: JSON.parse(String(init?.body ?? "null")) });
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(query: string) {
  window.history.replaceState(null, "", `/ebay-connected?${query}`);
  const { cameBackFromEbay } = await import("./ebayReturn");
  const { EbayComesBack } = await import("./EbayComesBack");
  expect(window.location.href).not.toContain("code");
  render(<EbayComesBack address={cameBackFromEbay} />);
}

it("finishes the sign-in and tells the tab it started in", async () => {
  const onDone = vi.fn();
  render(<SignIn comesBack onDone={onDone} />);
  expect(screen.queryByText(/copy the whole address/)).toBeNull();
  await open("state=TEST-state&code=TEST-code");
  await screen.findByText(/eBay is connected/);
  expect(asked).toHaveLength(1);
  expect(asked[0].body).toEqual({ address: expect.stringContaining("state=TEST-state&code=TEST-code") });
  await waitFor(() => expect(onDone).toHaveBeenCalled());
});

it("connects nothing when they say no at eBay", async () => {
  await open("error=access_denied");
  await screen.findByText(/nothing was connected/);
  expect(asked).toEqual([]);
});

it("asks for the address on a computer of your own", () => {
  render(<SignIn onDone={() => {}} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "https://ebay.test/?code=TEST" } });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect" }).disabled).toBe(false);
});
