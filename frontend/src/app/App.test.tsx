import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App } from "./App";
import { setAuthToken } from "../lib/apiClient";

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
        ? jsonResponse({ token: "TEST-TOKEN", user: TEST_USER })
        : jsonResponse({ detail: "Wrong username or password." }, 401),
    );
  }
  if (path === "/api/auth/sign-out") return Promise.resolve(jsonResponse({ signed_out: true }));
  return Promise.resolve(jsonResponse({ detail: "Not in this test." }, 404));
}

function serverWithSignInOff(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return String(input) === "/api/auth/auto-sign-in"
    ? Promise.resolve(jsonResponse({ token: "TEST-TOKEN", user: TEST_USER }))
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
    setAuthToken(null);
    vi.stubGlobal("fetch", vi.fn(fakeServer));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("signs in and shows the main navigation", async () => {
    await signIn();
    for (const area of ["Performance", "Inventory", "Bookkeeping", "Operations", "Sabo"]) {
      expect((await screen.findAllByRole("button", { name: area })).length).toBeGreaterThan(0);
    }
  });

  it("shows the server's reason when the password is wrong", async () => {
    await signIn("wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong username or password.");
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

  it("opens every main area without crashing", async () => {
    await signIn();
    for (const area of ["Performance", "Inventory", "Bookkeeping", "Operations", "Sabo"]) {
      fireEvent.click((await screen.findAllByRole("button", { name: area }))[0]);
    }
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
});
