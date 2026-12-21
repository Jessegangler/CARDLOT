import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { booksApi } from "../../api";
import { bankAccountLabel } from "../../format";
import { TasksCard } from "./TasksCard";

const BANK_TASK = { account_id: 7, name: "Test Bank", bank_account_number: "000-111-2222", lines_to_reconcile: 13 };
const TASK = { id: 1, name: "Order top loaders", created_at: "2026-12-21T10:00:00Z" };

describe("Tasks card", () => {
  beforeEach(() => {
    vi.spyOn(booksApi, "tasks").mockResolvedValue([]);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("lists the items to reconcile per bank account and opens Reconcile on that account", async () => {
    const go = vi.fn();
    render(<TasksCard reconcileTasks={[BANK_TASK]} payoutsWaiting={1} draftsToPost={0} go={go} />);

    fireEvent.click(await screen.findByRole("button", { name: /reconcile 13 items/i }));
    expect(go).toHaveBeenCalledWith("reconcile", 7);
    expect(screen.getByText("Test Bank · xxxx2222")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /review 1 payout,/i }));
    expect(go).toHaveBeenCalledWith("payouts");
    expect(screen.queryByText("Journals")).toBeNull();
  });

  it("adds a typed task and lists it", async () => {
    const add = vi.spyOn(booksApi, "addTask").mockResolvedValue(TASK);
    render(<TasksCard reconcileTasks={[]} payoutsWaiting={0} draftsToPost={0} go={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Task name"), { target: { value: "  Order top loaders " } });
    vi.mocked(booksApi.tasks).mockResolvedValue([TASK]);
    fireEvent.click(screen.getByRole("button", { name: "Add task" }));

    expect(await screen.findByLabelText("Order top loaders")).toBeTruthy();
    expect(add).toHaveBeenCalledWith("Order top loaders");
    expect((screen.getByLabelText("Task name") as HTMLInputElement).value).toBe("");
  });

  it("ticks a task off", async () => {
    vi.mocked(booksApi.tasks).mockResolvedValue([TASK]);
    const done = vi.spyOn(booksApi, "completeTask").mockResolvedValue(TASK);
    render(<TasksCard reconcileTasks={[]} payoutsWaiting={0} draftsToPost={0} go={vi.fn()} />);

    vi.mocked(booksApi.tasks).mockResolvedValue([]);
    fireEvent.click(await screen.findByLabelText("Order top loaders"));

    await waitFor(() => expect(screen.queryByLabelText("Order top loaders")).toBeNull());
    expect(done).toHaveBeenCalledWith(1);
  });

  it("says so when nothing is waiting", async () => {
    render(<TasksCard reconcileTasks={[]} payoutsWaiting={0} draftsToPost={0} go={vi.fn()} />);
    expect(await screen.findByText("Nothing waiting on you.")).toBeTruthy();
  });

  it("shows the account name alone when it has no number", () => {
    expect(bankAccountLabel({ name: "Cash", bank_account_number: "" })).toBe("Cash");
  });
});
