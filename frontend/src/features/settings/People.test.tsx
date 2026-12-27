import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UsersTab } from "./UsersTab";

const person = (id: number, username: string, role: string, more = {}) => ({
  ...{ id, username, role, display_name: "", business_role_id: null, business_role: null },
  ...{ switched_off: false, last_sign_in_at: null, open_todos: 0 },
  ...more,
});
const everything = ["people"];
const roles = {
  ready_made: ["approver", "partner"].map((role) => ({ role, permissions: everything, available: true })),
  business_roles: [],
};
const waiting = { id: 5, name: "TEST Sam", email: "sam@example.com", role: "partner", business_role: null };
const invitation = { ...waiting, works: false, works_until: "2026-12-01T12:00:00Z" };

let people: ReturnType<typeof person>[];
let canSeeAs: boolean;
const say = vi.fn();
const fetched = vi.fn();
/** What was sent to an address, if anything was. */
const sentTo = (path: string) => {
  const call = fetched.mock.calls.find(([url, init]) => url === path && init?.method !== "GET");
  return call ? JSON.parse(call[1].body) : undefined;
};
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  say.mockClear();
  canSeeAs = true;
  people = [person(1, "test-boss", "approver"), person(2, "lucas", "partner"), person(3, "jaren", "partner")];
  fetched.mockReset().mockImplementation(async (path: string) => {
    if (path === "/api/team") {
      const members = people.map(({ username }) => ({
        id: username[0].toUpperCase() + username.slice(1),
        active: true,
      }));
      return new Response(JSON.stringify({ members }));
    }
    if (path === "/api/roles") return new Response(JSON.stringify(roles));
    if (path === "/api/people")
      return new Response(JSON.stringify({ people, invitations: [invitation], can_see_as: canSeeAs }));
    if (path.startsWith("/api/people/invitations")) {
      return new Response(JSON.stringify({ invitation, link: "http://localhost:5173/#/invitation/test" }));
    }
    return new Response("{}");
  });
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("invites someone, and shows the link when it couldn't be emailed", async () => {
  render(<UsersTab me={1} say={say} />);
  expect(await screen.findByText(/Invitation ended/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Invite someone" })).toBeEnabled());
  click("Invite someone");
  fireEvent.change(screen.getByLabelText("Their name"), { target: { value: "TEST Sam" } });
  fireEvent.change(screen.getByLabelText("Their email address"), { target: { value: "sam@example.com" } });
  fireEvent.change(screen.getByLabelText(/Last day of their login/), { target: { value: "2027-04-30" } });
  click("Send invitation");
  expect(await screen.findByDisplayValue(/#\/invitation\/test/)).toBeInTheDocument();
  expect(screen.getByText(/only opens on the computer that runs CARDLOT/)).toBeInTheDocument();
  expect(sentTo("/api/people/invitations")).toEqual({
    ...{ name: "TEST Sam", email: "sam@example.com", role: "partner" },
    last_day: "2027-04-30",
  });
});

it("asks before switching off, and hands on the open to-dos", async () => {
  people[1].open_todos = 2;
  render(<UsersTab me={1} say={say} />);
  expect(await screen.findByRole("button", { name: "Switch off lucas" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Switch off test-boss" })).toBeNull(); // nobody themselves
  click("Switch off lucas");
  expect(sentTo("/api/people/2/switch-off")).toBeUndefined();
  fireEvent.change(screen.getByLabelText("Their 2 open to-dos go to"), { target: { value: "3" } });
  click("Switch off");
  await waitFor(() => expect(say).toHaveBeenCalledWith("lucas is switched off."));
  expect(sentTo("/api/people/2/switch-off")).toEqual({ todos_to: 3 });
});

it("asks for a second approver, and hands over only after a yes", async () => {
  render(<UsersTab me={1} say={say} />);
  expect(await screen.findByText("You are the only approver.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Hand CARDLOT over to"), { target: { value: "2" } });
  click("Hand over");
  expect(sentTo("/api/people/2/hand-over")).toBeUndefined();
  click("Yes, hand over");
  await waitFor(() => expect(sentTo("/api/people/2/hand-over")).toEqual({}));
});

it("changes the last day of someone's login, never an approver's", async () => {
  people[2] = person(3, "jaren", "accountant", { last_day: "2027-04-30" });
  render(<UsersTab me={1} say={say} />);
  expect(await screen.findByText(/Login works through/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Last day of test-boss's login" })).toBeNull();
  click("Last day of jaren's login");
  fireEvent.change(screen.getByLabelText(/Last day of the login/), { target: { value: "" } });
  click("Save");
  await waitFor(() => expect(sentTo("/api/people/3/last-day")).toEqual({ last_day: null }));
});

it("offers to see CARDLOT as someone who can sign in, where the server can do that", async () => {
  people[2].switched_off = true;
  render(<UsersTab me={1} say={say} />);
  expect(await screen.findByRole("button", { name: "See CARDLOT as lucas" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "See CARDLOT as test-boss" })).toBeNull(); // nobody themselves
  expect(screen.queryByRole("button", { name: "See CARDLOT as jaren" })).toBeNull();
  cleanup();

  canSeeAs = false; // behind a front desk
  render(<UsersTab me={1} say={say} />);
  expect(await screen.findByRole("button", { name: "Switch off lucas" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^See CARDLOT as/ })).toBeNull();
});
