// What the business doesn't use (#492) leaves the menus. An old link to it says so, and nothing else changes.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import featureList from "../../../backend/cardlot/services/features.py?raw";
import { setAuthToken } from "../lib/apiClient";
import { setFeaturesOff } from "../lib/features";
import { setPermissions } from "../lib/whoIsIn";
import { WhatWeUse } from "../features/settings/WhatWeUse";
import { App } from "./App";
import { openPages, SCREENS } from "./pageAddress";

/** Every switch the server has. */
const FEATURES = [...featureList.matchAll(/^ {4}"(\w+)": \("/gm)].map(([, key]) => key);

const reply = (body: unknown) => new Response(JSON.stringify(body));
const everyPage = () => SCREENS.flatMap((name) => openPages(name).map((page) => `${name}/${page}`));

let off: string[];
beforeEach(() => {
  setAuthToken(null);
  window.location.hash = "";
  off = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input === "/api/auth/auto-sign-in")
        return reply({ token: "TEST-TOKEN", user: { id: 1, username: "test", display_name: "" } });
      if (input === "/api/business") return reply({ features_off: off });
      if (input.startsWith("/api/business/features")) {
        if (init.method === "PUT") off = [input.split("/").pop()!];
        return reply(
          FEATURES.map((key) => ({
            key,
            name: key,
            on: !off.includes(key),
            still_open: key === "ebay" ? ["2 cards are listed"] : [],
          })),
        );
      }
      return new Promise<Response>(() => undefined); // still loading, which every page can show
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setPermissions(undefined);
  setFeaturesOff([]);
  window.location.hash = "";
});

it("takes pages away for every switch, and gives the same ones back", () => {
  const all = everyPage();
  expect(FEATURES.length).toBeGreaterThan(0);
  for (const key of FEATURES) {
    setFeaturesOff([key]);
    expect(everyPage().length, key).toBeLessThan(all.length);
  }
  setFeaturesOff([]);
  expect(everyPage()).toEqual(all);
});

it("leaves Events out of the top bar without shows and streams, and an old link says it is turned off", async () => {
  off = ["in_person", "whatnot", "mileage"];
  render(<App />);
  await screen.findByText(/game day/i);
  const areas = screen.getByRole("navigation", { name: "Areas" });
  expect(areas).not.toHaveTextContent("Events");

  fireEvent.click(screen.getByRole("button", { name: "Operations" }));
  expect(window.location.hash).toBe("#/ops/docs"); // not the mileage log it starts on otherwise

  await act(async () => {
    window.history.pushState(null, "", "#/events/shows");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(screen.getByText("This is turned off")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open it anyway" }));
  expect(screen.queryByText("This is turned off")).not.toBeInTheDocument();
  expect(window.location.hash).toBe("#/events/shows");
});

it("says what is still open before it turns something off", async () => {
  const say = vi.fn();
  render(<WhatWeUse say={say} />);
  fireEvent.click(await screen.findByRole("switch", { name: "ebay" }));
  expect(screen.getByRole("alert")).toHaveTextContent("2 cards are listed");
  expect(off).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Turn it off" }));
  await waitFor(() => expect(screen.getByRole("switch", { name: "ebay" })).not.toBeChecked());
  expect(say).toHaveBeenCalledWith("ebay is off.");
  // Nothing is open here, so it asks nothing.
  fireEvent.click(screen.getByRole("switch", { name: "grading" }));
  await waitFor(() => expect(off).toEqual(["grading"]));
});
