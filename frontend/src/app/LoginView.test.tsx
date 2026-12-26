import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LoginView } from "./LoginView";

const fetched = vi.fn();
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sent = () => JSON.parse(fetched.mock.calls[0][1].body);

beforeEach(() => {
  fetched.mockReset().mockImplementation(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

it("asks for a link when the password is forgotten", async () => {
  render(<LoginView v={{}} />);
  fireEvent.click(screen.getByRole("button", { name: "Forgot your password?" }));
  type(/email address/, "someone@example.com");
  fireEvent.click(screen.getByRole("button", { name: "Email me a link" }));
  expect(await screen.findByRole("status")).toHaveTextContent("a link is on its way");
  expect(sent()).toEqual({ email: "someone@example.com" });
});

it("sets a new password from the link, then shows the sign-in form", async () => {
  window.location.hash = "#/new-password/test-token";
  render(<LoginView v={{}} />);
  type(/New password \(/, "a-new-password-456");
  type(/New password again/, "a-new-password-457");
  fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
  expect(screen.getByRole("alert")).toHaveTextContent("don't match");
  expect(fetched).not.toHaveBeenCalled();

  type(/New password again/, "a-new-password-456");
  fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Your password is changed");
  expect(sent()).toEqual({ token: "test-token", new_password: "a-new-password-456" });
  expect(screen.getByLabelText("Username")).toBeInTheDocument();
  expect(window.location.hash).toBe("");
});

it("makes a login from an invitation, then shows the sign-in form", async () => {
  window.location.hash = "#/invitation/test-token";
  const page = { name: "TEST Sam", email: "sam@example.com", business: "TEST Cards", role: "partner" };
  fetched.mockImplementation(async (path: string) =>
    Response.json(path === "/api/auth/invitation" ? page : { username: "test-sam" }),
  );
  render(<LoginView v={{}} />);
  expect(await screen.findByText(/Welcome, TEST Sam/)).toHaveTextContent("TEST Cards");
  type(/Pick a username/, "Test-Sam");
  type(/Pick a password/, "a-new-password-456");
  type(/same password again/, "a-new-password-456");
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Sign in as test-sam");
  expect(window.location.hash).toBe("");
});
