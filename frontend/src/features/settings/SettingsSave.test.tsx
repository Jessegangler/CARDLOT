import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NotificationsTab } from "./NotificationsTab";
import { UsersTab } from "./UsersTab";
import { setPermissions } from "../../lib/whoIsIn";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const ACTIVE = { switched_off: false, last_sign_in_at: null, open_todos: 0 };

const EMAILS = {
  can_send: false,
  address: "",
  confirmed: false,
  kinds: { backup_failed: true },
  times: { quiet_from: 21, quiet_to: 8, summary: true, summary_at: 8 },
};

describe("Settings that save (#146)", () => {
  const say = vi.fn();
  let users: { id: number; username: string; display_name: string; role: string; business_role_id: null }[];
  const roles = {
    permissions: [
      { permission: "see_cost", words: "see what a card cost, and profit" },
      { permission: "sell", words: "sell, run a show and take a payment" },
      { permission: "post", words: "post, reverse or lock a month" },
    ],
    ready_made: [
      { role: "approver", permissions: ["people", "post", "see_cost"], available: true },
      { role: "partner", permissions: ["see_cost", "sell"], available: true },
      { role: "seller", permissions: ["sell"], available: false },
      { role: "accountant", permissions: ["see_cost"], available: true },
    ],
    business_roles: [
      { id: 7, name: "TEST packer", started_from: "partner", permissions: ["see_cost"], available: true },
    ],
  };
  let kinds: { kind: string; label: string; shown: boolean; locked: boolean }[];
  let refuse: string | null;

  beforeEach(() => {
    say.mockClear();
    refuse = null;
    users = [
      { id: 1, username: "test-approver", display_name: "Test Approver", role: "approver", business_role_id: null },
      { id: 2, username: "test-partner", display_name: "", role: "partner", business_role_id: null },
    ];
    kinds = [
      { kind: "bank_lines", label: "New bank transactions to match", shown: true, locked: false },
      { kind: "backup_failed", label: "A backup failed", shown: true, locked: true },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init: RequestInit = {}) => {
        if (refuse) return reply({ detail: refuse }, 400);
        const body = init.body ? JSON.parse(String(init.body)) : null;
        if (path === "/api/users") return reply(users);
        if (path === "/api/users/me/alert-emails") return reply(EMAILS);
        if (path === "/api/people") return reply({ people: users.map((u) => ({ ...u, ...ACTIVE })), invitations: [] });
        if (path === "/api/roles") return reply(roles);
        if (path === "/api/connections/states") return reply([]);
        if (path === "/api/users/2/permissions" && init.method === "PUT") {
          users = users.map((u) => (u.id === 2 ? { ...u, role: body.role } : u));
          return reply(users[1]);
        }
        if (init.method === "PUT") {
          kinds = kinds.map((k) => (k.kind === body.kinds[0].kind ? { ...k, shown: body.kinds[0].shown } : k));
        }
        return reply({ kinds });
      }),
    );
  });
  afterEach(() => {
    setPermissions(undefined);
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists the real logins and lets the approver change a role", async () => {
    render(<UsersTab me={1} say={say} />);
    const role = await screen.findByLabelText("test-partner's role");
    await waitFor(() => expect(role).toBeEnabled());
    fireEvent.change(role, { target: { value: "accountant" } });
    expect(await screen.findByDisplayValue("Accountant")).toBeInTheDocument();
    expect(say).toHaveBeenCalledWith("test-partner is now an accountant.");
  });

  it("shows the server's reason when a role can't change", async () => {
    render(<UsersTab me={1} say={say} />);
    const role = await screen.findByLabelText("test-partner's role");
    await waitFor(() => expect(role).toBeEnabled());
    refuse = "You can't give or take away what you don't have yourself: update CARDLOT.";
    fireEvent.change(role, { target: { value: "accountant" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("what you don't have yourself");
  });

  it("offers only roles that can be given, and nobody their own", async () => {
    setPermissions(["people", "see_cost", "sell"]); // someone who adds people but isn't an approver
    render(<UsersTab me={1} say={say} />);
    const role = await screen.findByLabelText("test-partner's role");
    await waitFor(() => expect(role).toBeEnabled());
    expect(screen.getByLabelText("Test Approver's role")).toBeDisabled();
    const inPicker = (name: string) => within(role).getByRole("option", { name });
    expect(inPicker("Seller (not available yet)")).toBeDisabled();
    expect(inPicker("Approver")).toBeDisabled();
    expect(inPicker("Accountant")).toBeEnabled();
    expect(inPicker("TEST packer")).toBeEnabled();
  });

  it("greys out every role for a partner", async () => {
    setPermissions(["see_cost"]);
    render(<UsersTab me={2} say={say} />);
    expect(await screen.findByLabelText("test-partner's role")).toBeDisabled();
    expect(screen.getByText("Only the approver can change roles.")).toBeInTheDocument();
  });

  it("switches a kind of notice off and keeps warnings locked on", async () => {
    render(<NotificationsTab say={say} />);
    const bankLines = await screen.findByRole("switch", { name: "New bank transactions to match" });
    expect(screen.getByRole("switch", { name: "A backup failed: always on" })).toBeDisabled();
    fireEvent.click(bankLines);
    await waitFor(() => expect(bankLines).toHaveAttribute("aria-checked", "false"));
    expect(say).toHaveBeenCalledWith('"New bank transactions to match" is off for you.');
  });
});
