import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EbaySignIn } from "../settings/EbaySteps";

let comesBack: boolean;
const asked: { url: string; body: unknown }[] = [];

beforeEach(() => {
  vi.resetModules(); // the page finishes a sign-in only once
  asked.length = 0;
  comesBack = true;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/sabo/ebay") return new Response(JSON.stringify({ comes_back: comesBack }));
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
  render(<EbaySignIn right={onDone} />);
  await new Promise((done) => setTimeout(done));
  expect(screen.queryByRole("textbox")).toBeNull();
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

it("asks for the address on a computer of your own", async () => {
  comesBack = false;
  render(<EbaySignIn right={() => {}} />);
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "https://ebay.test/?code=TEST" } });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Connect" }).disabled).toBe(false);
});
