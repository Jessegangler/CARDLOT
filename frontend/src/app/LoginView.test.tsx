import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LoginView } from "./LoginView";

const fetched = vi.fn();
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const posted = () => fetched.mock.calls.filter(([, asked]) => asked?.body);
const sent = (nth = 0) => JSON.parse(posted()[nth][1].body);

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
  expect(posted()).toEqual([]);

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

it("joins another business with the login someone has", async () => {
  window.location.hash = "#/invitation/2-test-token";
  const page = { name: "TEST Sam", email: "sam@example.com", business: "TEST", role: "partner", has_login: true };
  fetched.mockImplementation(async (path: string, asked?: { body?: string }) => {
    if (path === "/api/auth/invitation") return Response.json(page);
    return Response.json(asked?.body?.includes('"code"') ? { username: page.email } : { code_needed: true });
  });
  render(<LoginView v={{}} />);
  fireEvent.change(await screen.findByLabelText(/Pick a username/), { target: { value: "sam" } });
  expect(screen.queryByLabelText(/same password again/)).toBeNull();
  type(/password you have/, "short-old-one");
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  fireEvent.change(await screen.findByLabelText(/Code from your/), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Sign in as sam@example.com");
  expect(sent(2)).toEqual({ token: "2-test-token", username: "sam", password: "short-old-one", code: "123456" });
});

it("asks for the email address on a server with several businesses", async () => {
  fetched.mockImplementation(async () => Response.json({ sign_in_by_email: true }));
  render(<LoginView v={{}} />);
  expect(await screen.findByLabelText("Email address")).toBeInTheDocument();
});

it("opens the business that is picked", async () => {
  const opened = vi.fn();
  const businesses = [1, 2].map((number) => ({ number, name: `TEST shop ${number}` }));
  fetched.mockImplementation(async () => Response.json({ businesses, may_make: false }));
  render(<LoginView v={{ loginStep: "pick", businessPicked: opened }} />);
  fireEvent.click(await screen.findByRole("button", { name: "TEST shop 2" }));
  await vi.waitFor(() => expect(opened).toHaveBeenCalled());
  expect(sent()).toEqual({ number: 2 });
  expect(screen.queryByRole("button", { name: "Add a business" })).toBeNull();
});

it("adds a business and shows the link for its owner", async () => {
  const made = {
    business: { number: 3, name: "TEST Gamma" },
    link: "https://example.com/#/invitation/3-x",
  };
  fetched.mockImplementation(async (_path: string, asked?: { body?: string }) =>
    Response.json(asked?.body ? made : { businesses: [], may_make: true }),
  );
  render(<LoginView v={{ loginStep: "pick" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Add a business" }));
  type(/Name of the business/, "TEST Gamma");
  type(/owner's name/, "TEST Alex");
  type(/owner's email/, "alex@example.com");
  type(/username for the owner/, "alex");
  fireEvent.click(screen.getByRole("button", { name: "Make this business" }));
  expect(await screen.findByRole("status")).toHaveTextContent("TEST Gamma is ready");
  expect(screen.getByRole("status")).toHaveTextContent(made.link);
});

it("gives a new owner their login, without asking for a username", async () => {
  window.location.hash = "#/invitation/3-test-token";
  const page = { name: "TEST Alex", email: "alex@example.com", business: "TEST", role: "", username: "alex" };
  fetched.mockImplementation(async (path: string) =>
    Response.json(path === "/api/auth/invitation" ? page : { username: page.email }),
  );
  render(<LoginView v={{}} />);
  expect(await screen.findByText(/Welcome, TEST Alex/)).toHaveTextContent("Your username there is alex.");
  expect(screen.queryByLabelText(/Pick a username/)).toBeNull();
  type(/Pick a password/, "a-new-password-456");
  type(/same password again/, "a-new-password-456");
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Sign in as alex@example.com");
});

it("changes the email address from the link that was sent there", async () => {
  window.location.hash = "#/new-email/test-token";
  fetched.mockImplementation(async () => Response.json({ email: "new@example.com" }));
  render(<LoginView v={{}} />);
  fireEvent.click(screen.getByRole("button", { name: "Use this address" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Sign in as new@example.com");
  expect(sent()).toEqual({ token: "test-token" });
});

it("shows the name of the business once its owner puts it there", async () => {
  fetched.mockImplementation(async (path: string) =>
    Response.json(path === "/api/health" ? {} : { shows_business: true, name: "TEST Shop", has_logo: false }),
  );
  render(<LoginView v={{}} />);
  expect(await screen.findByText("TEST Shop")).toBeInTheDocument();
});
