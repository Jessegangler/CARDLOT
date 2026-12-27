// "A menu never leads to a page the person can't open" (#437). The whole app runs as each ready-made role against a
// stand-in server that refuses exactly what the real one does: the roles and the routes are read from the server's code.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import permissionList from "../../../backend/cardlot/permissions.py?raw";
import permissionTable from "../../../backend/tests/test_permissions.py?raw";
import { mayOpen } from "../lib/access";
import { setPermissions } from "../lib/whoIsIn";
import { App } from "./App";
import { openPages, SCREENS } from "./pageAddress";

const ROLES = ["approver", "partner", "accountant", "manager", "seller", "lister", "helper"];
const METHODS: Record<string, string> = { G: "GET", P: "POST", U: "PUT", A: "PATCH", D: "DELETE" };

/** The table at the top of test_permissions.py: one line per permission, an x for each role that has it. */
function permissionsOf(role: string): string[] {
  const table = permissionTable.split('TABLE = """')[1].split('"""')[0].trim().split("\n").slice(1);
  return table.flatMap((line) => {
    const [permission, ...marks] = line.trim().split(/\s+/);
    return marks[ROLES.indexOf(role)] === "x" ? [permission] : [];
  });
}

/** Every route of the server, with the permission it needs. */
const ROUTES = [...permissionList.matchAll(/^ {4}Permission\.(\w+): """\n([^"]*)"""/gm)]
  .flatMap(([, name, lines]) =>
    lines
      .trim()
      .split("\n")
      .map((line) => {
        const [letter, path] = line.trim().split(" ");
        const words = path.replace(/\{\w+\}/g, "[^/]+");
        return {
          method: METHODS[letter],
          path: new RegExp(`^/api${words}$`),
          names: path.includes("{"),
          needs: name.toLowerCase(),
        };
      }),
  )
  .sort((one, other) => Number(one.names) - Number(other.names)); // "/users/me" before "/users/{user_id}"

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe.each(ROLES)("the menus of the %s", (role) => {
  let has: string[];
  let refused: string[];

  beforeEach(async () => {
    window.location.hash = "";
    has = permissionsOf(role);
    refused = [];
    const user = () => ({ id: 1, username: "test-person", display_name: "", role, permissions: has, sign_in_on: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init: RequestInit = {}) => {
        const path = input.split("?")[0];
        if (path === "/api/auth/auto-sign-in") return reply({ user: user() });
        if (path === "/api/auth/me") return reply(user());
        // The app waits for these before it opens.
        const first = ["/api/business", "/api/business/owners", "/api/workers/names", "/api/team"];
        if (first.includes(path)) return reply({}, 404);
        const method = init.method ?? "GET";
        const route = ROUTES.find((each) => each.method === method && each.path.test(path));
        if (!route) throw new Error(`The server has no ${method} ${path}`);
        if (route.needs === "own" || route.needs === "open" || has.includes(route.needs)) {
          return new Promise<Response>(() => undefined); // still loading, which every page can show
        }
        refused.push(`${window.location.hash} asks ${method} ${path}`);
        return reply({ detail: "Not with your role." }, 403);
      }),
    );
    render(<App />);
    await screen.findByText(/game day/i);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    setPermissions(undefined);
    window.location.hash = "";
  });

  const goTo = (address: string) =>
    act(async () => {
      window.history.pushState(null, "", address);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

  it("opens only pages the server lets them see, also from the address bar", async () => {
    for (const screenKey of SCREENS) {
      const everyPage = ALL_PAGES[screenKey];
      for (const page of everyPage) {
        await goTo(`#/${screenKey}/${page}`);
        const [, openScreen, openPage] = window.location.hash.split("/");
        const isTheirs = mayOpen(screenKey, page);
        expect(openScreen === screenKey && openPage === page, `${screenKey}/${page}`).toBe(isTheirs);
      }
    }
    expect(refused).toEqual([]);
  });

  it("has a button at the top for every part they can open, and none that leads elsewhere", async () => {
    const areas = screen.getByRole("navigation", { name: "Areas" });
    for (const button of [...areas.querySelectorAll("button")]) {
      fireEvent.click(button);
      expect(window.location.hash, button.textContent ?? "").not.toBe("#/");
    }
    await waitFor(() => expect(refused).toEqual([]));
  });

  it("follows a role that was changed to one that may do less, without signing in again", async () => {
    await goTo("#/inventory/db");
    has = ["own", "see_team"];
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await waitFor(() => expect(window.location.hash).toBe("#/"));
    expect(screen.queryByRole("button", { name: "Inventory" })).not.toBeInTheDocument();
  });
});

const ALL_PAGES = Object.fromEntries(SCREENS.map((screenKey) => [screenKey, openPages(screenKey)]));
