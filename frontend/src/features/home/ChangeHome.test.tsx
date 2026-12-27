import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setPermissions, setSeeingAs } from "../../lib/whoIsIn";
import { ChangeHome } from "./ChangeHome";
import { STANDARD_LAYOUT } from "./homeBoxes";
import type { HomeSettings } from "./homeLayoutApi";

const HOME: HomeSettings = { layout: STANDARD_LAYOUT, is_own: false, is_locked: false };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setPermissions(undefined);
  setSeeingAs("");
});

it("offers only what they may see, and saves what they untick", async () => {
  setPermissions(["see_team"]);
  const answer = { ...HOME, is_own: true };
  const fetched = vi.fn(async (_path: string, _init?: RequestInit) => new Response(JSON.stringify(answer)));
  vi.stubGlobal("fetch", fetched);
  const changed = vi.fn();
  render(<ChangeHome home={HOME} changed={changed} />);
  fireEvent.click(screen.getByRole("button", { name: "Change my Home" }));
  expect(screen.queryByLabelText("Recent sales")).toBeNull(); // says what cards cost
  expect(screen.queryByLabelText("This week")).toBeNull();
  fireEvent.click(screen.getByLabelText("Sticky notes"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(changed).toHaveBeenCalledWith(answer));
  expect(JSON.parse(String(fetched.mock.calls[0][1]?.body))).toEqual({ ...STANDARD_LAYOUT, hidden: ["notes"] });
});

it("isn't there when the owner locked it, nor while looking at someone else's CARDLOT", () => {
  render(<ChangeHome home={{ ...HOME, is_locked: true }} changed={vi.fn()} />);
  setSeeingAs("TEST Ann");
  render(<ChangeHome home={HOME} changed={vi.fn()} />);
  expect(screen.queryByRole("button")).toBeNull();
});
