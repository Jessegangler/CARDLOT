import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NotificationsTab } from "./NotificationsTab";
import { UsersTab } from "./UsersTab";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Settings that save (#146)", () => {
  const say = vi.fn();
  let users: { id: number; username: string; display_name: string; role: string }[];
  let kinds: { kind: string; label: string; shown: boolean; locked: boolean }[];
  let refuse: string | null;

  beforeEach(() => {
    say.mockClear();
    refuse = null;
    users = [
      { id: 1, username: "test-approver", display_name: "Test Approver", role: "approver" },
      { id: 2, username: "test-partner", display_name: "", role: "partner" },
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
        if (path === "/api/users/2" && init.method === "PATCH") {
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
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists the real logins and lets the approver change a role", async () => {
    render(<UsersTab isApprover say={say} />);
    const role = await screen.findByLabelText("test-partner's role");
    fireEvent.change(role, { target: { value: "accountant" } });
    expect(await screen.findByDisplayValue("Accountant")).toBeInTheDocument();
    expect(say).toHaveBeenCalledWith("test-partner is now an accountant.");
  });

  it("shows the server's reason when a role can't change", async () => {
    render(<UsersTab isApprover say={say} />);
    const role = await screen.findByLabelText("Test Approver's role");
    refuse = "CARDLOT needs at least one approver, or nobody could post or lock the books.";
    fireEvent.change(role, { target: { value: "partner" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("at least one approver");
  });

  it("greys out every role for a partner", async () => {
    render(<UsersTab isApprover={false} say={say} />);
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
