import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setTeam } from "../../lib/team";
import { todayLocal } from "../performance/dateRange";
import { ShowDayTodos } from "./ShowDayTodos";

const SHOW = {
  id: 1,
  title: "TEST show",
  type: "show",
  start_date: todayLocal(),
  start_time: "",
  end_time: "",
  all_day: true,
  repeat: "none",
  weekdays: [],
  stop: "never",
  stop_date: null,
  stop_count: null,
  location: "",
  notes: "",
  reminders: [],
};

const JOBS = ["Run sheet", "Cash box", "Ship", "Deposit", "Mileage"].map((job, index) => ({
  id: index + 1,
  job,
  owner: index === 4 ? "" : "Lucas",
  due_after: 0,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ShowDayTodos", () => {
  it("adds nothing until clicked, and Add all after a failure adds only what is missing", async () => {
    const saved: { id: number; owner: string; text: string; due: string; done_at: null }[] = [];
    let posts = 0;
    setTeam({ members: ["Lucas", "Jaren"].map((name) => ({ id: name, name, color: "#475569" })) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
        if (String(input) === "/api/calendar/events") return reply([SHOW]);
        if (String(input) === "/api/show-jobs") return reply(JOBS);
        if (String(input) === "/api/notes") return reply([]);
        if (init?.method !== "POST") return reply(saved);
        if (++posts === 3) return reply({ detail: "The server is busy." }, 500);
        const todo = { id: posts, ...JSON.parse(String(init.body)), done_at: null };
        saved.push(todo);
        return reply(todo, 201);
      }),
    );
    render(<ShowDayTodos onTodosAdded={() => undefined} canChange />);
    const addAll = await screen.findByRole("button", { name: "Add all" });
    expect(posts).toBe(0);
    expect(addAll).toBeDisabled(); // One job has nobody yet.
    fireEvent.change(screen.getByLabelText("Who does: Mileage (TEST show)"), { target: { value: "Jaren" } });

    fireEvent.click(addAll);
    expect(await screen.findByRole("alert")).toHaveTextContent("The server is busy.");
    expect(await screen.findAllByText("Added")).toHaveLength(2);

    await vi.waitFor(() => expect(addAll).toBeEnabled());
    fireEvent.click(addAll);
    await vi.waitFor(() => expect(screen.getAllByText("Added")).toHaveLength(5));
    expect(new Set(saved.map((todo) => todo.text)).size).toBe(5);
    expect(saved.map((todo) => todo.owner)).toEqual(["Lucas", "Lucas", "Lucas", "Lucas", "Jaren"]);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
