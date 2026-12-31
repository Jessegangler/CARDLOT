import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setPermissions } from "../../lib/whoIsIn";
import { UsersTab } from "./UsersTab";

const LINES = { see_cost: "see what a card cost", sell: "sell", post: "post" };
const ROLES = {
  permissions: Object.entries(LINES).map(([permission, words]) => ({ permission, words })),
  ready_made: [
    { role: "approver", permissions: ["people", "see_cost", "sell", "post"], available: true },
    { role: "partner", permissions: ["see_cost", "sell"], available: true },
    { role: "seller", permissions: ["sell"], available: false },
  ],
  business_roles: [{ id: 7, name: "TEST packer", started_from: "partner", permissions: ["see_cost"], available: true }],
};
const login = (id: number, role: string) => ({ id, username: `test-${id}`, display_name: "", role });
const asPerson = {
  business_role_id: null,
  business_role: null,
  switched_off: false,
  last_sign_in_at: null,
  open_todos: 0,
};
const PEOPLE = [
  { ...login(1, "approver"), ...asPerson },
  { ...login(2, "partner"), ...asPerson },
];

let sent: [string, string, unknown][];
const say = vi.fn();

beforeEach(() => {
  sent = [];
  say.mockClear();
  setPermissions(["people", "see_cost", "sell", "post"]);
  const reply = (body: unknown) => new Response(JSON.stringify(body));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit) => {
      if (init.method !== "GET") {
        const body = init.body ? JSON.parse(String(init.body)) : null;
        sent.push([String(init.method), path, body]);
        return reply({ id: 9, ...body });
      }
      if (path === "/api/people") return reply({ people: PEOPLE, invitations: [] });
      if (path === "/api/roles") return reply(ROLES);
      return reply({ permissions: ["see_cost", "sell"] });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setPermissions(undefined);
});

const fineTune = async () => {
  render(<UsersTab me={1} say={say} />);
  fireEvent.click(await screen.findByRole("button", { name: "Fine-tune what test-2 can do" }));
  const opened = within(screen.getByRole("dialog"));
  await opened.findByRole("checkbox", { name: /^Sell/ });
  return opened;
};

it("sends what is ticked on and off for one person", async () => {
  const opened = await fineTune();
  expect(screen.queryByRole("button", { name: "Fine-tune what test-1 can do" })).toBeNull();
  expect(screen.getByRole("button", { name: "Switch off test-2" })).toBeInTheDocument();
  // Nobody can lose these while CARDLOT hides no figures.
  expect(opened.getByRole("checkbox", { name: /^See what a card cost/ })).toBeDisabled();
  fireEvent.click(opened.getByRole("checkbox", { name: /^Sell/ }));
  fireEvent.click(opened.getByRole("checkbox", { name: /^Post/ }));
  fireEvent.click(opened.getByRole("button", { name: "Save for test-2" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent).toEqual([["PUT", "/api/users/2/permissions", { role: "partner", added: ["post"], removed: ["sell"] }]]);
});

it("doesn't let someone give what they don't have", async () => {
  setPermissions(["people", "see_cost", "sell"]);
  const opened = await fineTune();
  expect(opened.getByRole("checkbox", { name: /^Post/ })).toBeDisabled();
  expect(opened.getByRole("checkbox", { name: /^Sell/ })).toBeEnabled();
});

it("has yes, asks and no for what someone can ask a yes for", async () => {
  const before = [...ROLES.permissions];
  ROLES.permissions.push(
    { permission: "sell_below_lowest", words: "sell below the lowest price" },
    { permission: "ask_below_lowest", words: "ask to sell below the lowest price" },
  );
  setPermissions(["people", "see_cost", "sell", "post", "sell_below_lowest"]);
  const opened = await fineTune();
  ROLES.permissions = before;
  const answer = opened.getByRole("combobox", { name: "Sell below the lowest price" });
  expect(answer).toHaveValue("no");
  expect(opened.queryByText(/^Ask to sell/)).toBeNull();
  fireEvent.change(answer, { target: { value: "yes" } });
  fireEvent.change(answer, { target: { value: "asks" } });
  expect(opened.getByText(/the role says no/)).toBeInTheDocument();
  fireEvent.click(opened.getByRole("button", { name: "Save for test-2" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0][2]).toEqual({ role: "partner", added: ["ask_below_lowest"], removed: [] });
});

it("keeps the ticks as a role, and gives it to them", async () => {
  const opened = await fineTune();
  fireEvent.click(opened.getByRole("checkbox", { name: /^Sell/ }));
  fireEvent.change(opened.getByLabelText("Name of the new role"), { target: { value: "TEST helper" } });
  fireEvent.click(opened.getByRole("button", { name: "Save as a role" }));
  await waitFor(() => expect(say).toHaveBeenCalled());
  expect(sent).toEqual([
    ["POST", "/api/roles", { name: "TEST helper", started_from: "partner", permissions: ["see_cost"] }],
    ["PUT", "/api/users/2/permissions", { business_role_id: 9 }],
  ]);
});

it("changes and makes the business's own roles", async () => {
  render(<UsersTab me={1} say={say} />);
  fireEvent.click(await screen.findByRole("button", { name: "Change TEST packer" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /^Sell/ }));
  fireEvent.click(screen.getByRole("button", { name: "Save role" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "New role" }));
  const from = within(screen.getByLabelText("Start from")).getAllByRole("option");
  expect(from.map((each) => each.textContent)).toEqual(["Partner"]);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "TEST second" } });
  fireEvent.click(screen.getByRole("button", { name: "Save role" }));
  await waitFor(() => expect(sent).toHaveLength(2));
  const changed = { name: "TEST packer", started_from: "partner", permissions: ["see_cost", "sell"] };
  const made = { name: "TEST second", started_from: "partner", permissions: ["see_cost", "sell"] };
  expect(sent).toEqual([
    ["PUT", "/api/roles/7", changed],
    ["POST", "/api/roles", made],
  ]);
});
