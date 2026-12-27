import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "./App";

const TEST_USER = { id: 1, username: "test-approver", display_name: "", role: "approver" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** A stand-in server: the test password signs in, anything else gets the server's plain reason. */
function fakeServer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = String(input);
  if (path === "/api/auth/sign-in") {
    const { password } = JSON.parse(String(init?.body));
    return Promise.resolve(
      password === "test-password"
        ? jsonResponse({ user: TEST_USER })
        : jsonResponse({ detail: "Wrong username or password." }, 401),
    );
  }
  if (path === "/api/auth/sign-out") return Promise.resolve(jsonResponse({ signed_out: true }));
  return Promise.resolve(jsonResponse({ detail: "Not in this test." }, 404));
}

function serverWithSignInOff(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return String(input) === "/api/auth/auto-sign-in"
    ? Promise.resolve(jsonResponse({ user: TEST_USER }))
    : fakeServer(input, init);
}

async function signIn(password = "test-password") {
  render(<App />);
  fireEvent.change(await screen.findByLabelText(/username/i), { target: { value: "test-approver" } });
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: /sign in/i }));
}

describe("App", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(fakeServer));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows no notifications nobody sent, and opens their settings from the inbox", async () => {
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications, 0 unread" }));
    expect(screen.getByText("all caught up")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open the notifications page →" }));
    expect(screen.getByText(/You're all caught up/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Notification settings" }));
    expect(screen.getByRole("tab", { name: "Notification settings" })).toHaveAttribute("aria-selected", "true");
  });

  it("opens Operations on the mileage log, with its tab ahead of Documents", async () => {
    await signIn();
    fireEvent.click((await screen.findAllByRole("button", { name: "Operations" }))[0]);
    const mileageTab = screen.getByRole("button", { name: "Mileage log" });
    const documentsTab = screen.getByRole("button", { name: "Documents" });
    expect(mileageTab).toHaveClass("acctTabOn");
    expect(mileageTab.nextElementSibling).toBe(documentsTab);
    fireEvent.click(documentsTab);
    expect(documentsTab).toHaveClass("acctTabOn");
  });

  it("stays on the open page after a refresh, and goes back to the page before", async () => {
    vi.stubGlobal("fetch", vi.fn(serverWithSignInOff));
    render(<App />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Operations" }))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Documents" }));
    expect(window.location.hash).toBe("#/ops/docs");

    cleanup(); // A refresh: the app starts over at the same address.
    render(<App />);
    expect(await screen.findByRole("button", { name: "Documents" })).toHaveClass("acctTabOn");

    window.history.back();
    await waitFor(() => expect(screen.getByRole("button", { name: "Mileage log" })).toHaveClass("acctTabOn"));
    window.history.back();
    expect(await screen.findByText(/game day/i)).toBeInTheDocument();
  });

  it("shows the neon logo as a home button", async () => {
    await signIn();
    const inventory = (await screen.findAllByRole("button", { name: "Inventory" }))[0];
    const homeButton = screen.getByRole("button", { name: "CardLot home" });
    expect(homeButton.querySelector(".neonLogo")).toBeInTheDocument();
    fireEvent.click(inventory);
    expect(inventory).toHaveClass("nbOn");
    fireEvent.click(homeButton);
    expect(inventory).not.toHaveClass("nbOn");
  });

  it("puts the neon mist behind the top bar, hidden from screen readers", async () => {
    await signIn();
    const header = await screen.findByRole("banner");
    expect(header.firstElementChild).toHaveClass("neonMist");
    expect(header.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });

  it("signs in and shows the main navigation", async () => {
    await signIn();
    for (const area of ["Performance", "Inventory", "Bookkeeping", "Operations", "Sabo"]) {
      expect((await screen.findAllByRole("button", { name: area })).length).toBeGreaterThan(0);
    }
  });

  it("has no gear: the account menu holds the settings, and says sign-in is off instead of Log out", async () => {
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: "Account menu for Test-approver" }));
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
    for (const item of ["Add a picture", "My account", "Notification settings", "Users and roles", "Backups"]) {
      expect(screen.getByRole("menuitem", { name: item })).toBeInTheDocument();
    }
    expect(screen.getByText("Sign-in is off while we test")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Log out" })).not.toBeInTheDocument();
  });

  it("logs out from the account menu when sign-in is on, but not while the server can't be reached", async () => {
    let session = false;
    let unreachable = true;
    const server = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/auth/me") {
        return Promise.resolve(session ? jsonResponse({ ...TEST_USER, sign_in_on: true }) : jsonResponse({}, 401));
      }
      if (path === "/api/auth/sign-in") session = true;
      if (path === "/api/auth/sign-out") {
        if (unreachable) return Promise.reject(new TypeError("Failed to fetch"));
        session = false;
      }
      return fakeServer(input, init);
    });
    vi.stubGlobal("fetch", server);
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: "Account menu for Test-approver" }));
    const logOut = await screen.findByRole("menuitem", { name: "Log out" });
    fireEvent.click(logOut);
    expect(await screen.findByText(/You are still signed in/)).toBeInTheDocument();
    unreachable = false;
    fireEvent.click(logOut);
    expect(await screen.findByLabelText(/username/i)).toBeInTheDocument();
    expect(session).toBe(false);
  });

  it("shows the server's reason when the password is wrong", async () => {
    await signIn("wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong username or password.");
  });

  it("asks who has the second step for their code", async () => {
    const codes: string[] = [];
    const server = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== "/api/auth/sign-in") return fakeServer(input, init);
      const { code } = JSON.parse(String(init?.body));
      codes.push(code);
      if (!code) return Promise.resolve(jsonResponse({ user: null, code_needed: true }));
      return Promise.resolve(
        code === "123456" ? jsonResponse({ user: TEST_USER }) : jsonResponse({ detail: "That code is wrong." }, 400),
      );
    });
    vi.stubGlobal("fetch", server);
    await signIn();
    const type = (code: string) => {
      fireEvent.change(screen.getByLabelText(/Code from your authenticator app/), { target: { value: code } });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    };
    await screen.findByText("One more step");
    type("000000");
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is wrong.");
    type("123456");
    expect(await screen.findByRole("button", { name: "Account menu for Test-approver" })).toBeInTheDocument();
    expect(codes).toEqual(["", "000000", "123456"]);
  });

  it("lets who can't do without the second step set it up before anything opens", async () => {
    const me = { ...TEST_USER, sign_in_on: true, second_step_missing: true };
    const server = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "/api/auth/me" ? Promise.resolve(jsonResponse(me)) : fakeServer(input, init),
    );
    vi.stubGlobal("fetch", server);
    render(<App />);
    expect(await screen.findByText("Set up the second step")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
  });

  it("opens again when someone else signed in from another tab", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, hash: "", reload });
    let id = TEST_USER.id;
    const server = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "/api/auth/me"
        ? Promise.resolve(jsonResponse({ ...TEST_USER, id, sign_in_on: true }))
        : fakeServer(input, init),
    );
    vi.stubGlobal("fetch", server);
    render(<App />);
    await screen.findByRole("button", { name: "Account menu for Test-approver" });
    const asked = server.mock.calls.length;
    fireEvent.focus(window);
    await waitFor(() => expect(server.mock.calls.length).toBeGreaterThan(asked));
    expect(reload).not.toHaveBeenCalled();
    id = 2;
    await waitFor(() => {
      fireEvent.focus(window);
      expect(reload).toHaveBeenCalled();
    });
  });

  it("skips the sign-in screen when sign-in is off on the server", async () => {
    vi.stubGlobal("fetch", vi.fn(serverWithSignInOff));
    render(<App />);
    expect((await screen.findAllByRole("button", { name: "Bookkeeping" })).length).toBeGreaterThan(0);
  });

  it("waits for a server that is still starting instead of showing the sign-in screen", async () => {
    const fetchMock = vi.fn(serverWithSignInOff);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent("Starting CARDLOT");
    const buttons = await screen.findAllByRole("button", { name: "Bookkeeping" }, { timeout: 3000 });
    expect(buttons.length).toBeGreaterThan(0);
  });

  it("remembers the theme after a refresh, also for someone who isn't one of the three partners", async () => {
    vi.stubGlobal("fetch", vi.fn(serverWithSignInOff));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /^Account menu/ }));
    fireEvent.click(screen.getByText("Theme"));
    fireEvent.click(screen.getByRole("button", { name: "Dim" }));
    cleanup();

    render(<App />);
    await screen.findByRole("button", { name: /^Account menu/ });
    expect(document.querySelector(".th-dim")).not.toBeNull();
    window.localStorage.clear();
  });

  it("keeps your theme and to-dos yours after you change the name shown", async () => {
    const jesse = { id: 2, username: "jesse", display_name: "", role: "approver" };
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === "/api/auth/sign-in") return Promise.resolve(jsonResponse({ user: jesse }));
        if (path === "/api/team") {
          return Promise.resolve(
            jsonResponse({ members: [{ id: "Jesse", name: "Jesse", color: "#475569", active: true }] }),
          );
        }
        if (path === "/api/users/me" && init?.method === "PATCH") {
          const { display_name } = JSON.parse(String(init.body));
          if (!display_name) return Promise.resolve(jsonResponse({ detail: "Please enter a name." }, 400));
          return Promise.resolve(jsonResponse({ ...jesse, display_name }));
        }
        return fakeServer(input, init);
      }),
    );
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/username/i), { target: { value: "jesse" } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    fireEvent.click(await screen.findByRole("button", { name: /^Account menu/ }));
    fireEvent.click(screen.getByText("Theme"));
    fireEvent.click(screen.getByRole("button", { name: "Night game" }));
    expect(document.querySelector(".th-night")).not.toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "My account" }));
    fireEvent.change(screen.getByLabelText("Name shown in the app"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Please enter a name.");
    fireEvent.change(screen.getByLabelText("Name shown in the app"), { target: { value: "Jesse G" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("Name saved.")).toBeInTheDocument();

    expect(document.querySelector(".th-night")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "CardLot home" }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Game day, Jesse G");
    expect(screen.getByText("(you)")).toBeInTheDocument();
  });

  it("opens every main area without crashing", async () => {
    await signIn();
    for (const area of ["Performance", "Inventory", "Bookkeeping", "Operations", "Sabo"]) {
      fireEvent.click((await screen.findAllByRole("button", { name: area }))[0]);
    }
  });

  it("switches between the four themes from the waffle menu", async () => {
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: "Extra tools" }));
    fireEvent.click(screen.getByRole("button", { name: /^Theme/ }));
    for (const [name, themeClass] of [
      ["Lights out", ".th-lights"],
      ["Dim", ".th-dim"],
      ["Night game", ".th-night"],
      ["Light", ".th-light"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(document.querySelector(themeClass)).not.toBeNull();
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    }
  });

  describe.each([
    { menu: "waffle menu", button: "Extra tools", inside: "Mileage log" },
    { menu: "account menu", button: /^Account menu/, inside: "Backups" },
    { menu: "notifications", button: /notifications/i, inside: "History" },
  ])("$menu", ({ button, inside }) => {
    async function openMenu() {
      await signIn();
      const menuButton = await screen.findByRole("button", { name: button });
      fireEvent.click(menuButton);
      return { menuButton, panelText: screen.getByText(inside) };
    }

    it("closes on a click anywhere else on the page", async () => {
      const { panelText } = await openMenu();
      fireEvent.mouseDown(document.body);
      expect(panelText).not.toBeInTheDocument();
    });

    it("closes on Escape", async () => {
      const { panelText } = await openMenu();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(panelText).not.toBeInTheDocument();
    });

    it("stays open on a click inside it, and its button still closes it", async () => {
      const { menuButton, panelText } = await openMenu();
      fireEvent.mouseDown(panelText);
      expect(panelText).toBeInTheDocument();
      fireEvent.mouseDown(menuButton);
      fireEvent.click(menuButton);
      expect(panelText).not.toBeInTheDocument();
    });
  });

  it("closes the calendar's day and Add event form on a click elsewhere, keeping what was typed", async () => {
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: "Extra tools" }));
    fireEvent.click(screen.getByRole("button", { name: "Business calendar" }));
    const openDay = async () => {
      fireEvent.doubleClick(screen.getByRole("button", { name: / 9$/ }));
      return screen.findByRole("dialog", { name: "Add event" });
    };
    const form = await openDay();
    fireEvent.change(within(form).getAllByRole("textbox")[0], { target: { value: "Test show" } });
    fireEvent.mouseDown(form);
    expect(form).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(form).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close day" })).not.toBeInTheDocument();
    expect(within(await openDay()).getByDisplayValue("Test show")).toBeInTheDocument();
  });

  it("adds and changes a calendar event with everything typed in the form", async () => {
    await signIn();
    fireEvent.click(await screen.findByRole("button", { name: "Extra tools" }));
    fireEvent.click(screen.getByRole("button", { name: "Business calendar" }));
    expect(screen.getByText("Nothing on this day.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "+ Add event" }));
    const form = await screen.findByRole("dialog", { name: "Add event" });
    fireEvent.click(within(form).getByRole("button", { name: "Save event" }));
    expect(within(form).getByRole("alert")).toHaveTextContent("Give the event a name.");
    fireEvent.change(within(form).getByLabelText("Event name"), { target: { value: "Test show" } });
    fireEvent.change(within(form).getByLabelText("Starts"), { target: { value: "5:00 PM" } });
    fireEvent.change(within(form).getByLabelText("Ends"), { target: { value: "8:00 PM" } });
    fireEvent.change(within(form).getByLabelText("Location"), { target: { value: "Test hall" } });
    fireEvent.click(within(form).getByRole("button", { name: "Yearly" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save event" }));
    expect(screen.getAllByText("5:00 PM to 8:00 PM · Yearly · Test hall")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const edit = screen.getByRole("dialog", { name: "Change event" });
    expect(within(edit).getByLabelText("Location")).toHaveValue("Test hall");
    fireEvent.click(within(edit).getByRole("checkbox", { name: "All day" }));
    fireEvent.click(within(edit).getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("All day · Yearly · Test hall")).toBeInTheDocument();
  });
});
