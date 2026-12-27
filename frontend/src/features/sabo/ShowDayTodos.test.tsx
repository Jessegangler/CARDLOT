import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setFeaturesOff } from "../../lib/features";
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
    setTeam({ members: ["Lucas", "Jaren"].map((name) => ({ id: name, name, color: "#475569", active: true })) });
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

it("leaves out a job about something the business has turned off", async () => {
  setFeaturesOff(["mileage"]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const jobs = [...JOBS.slice(0, 4), { ...JOBS[4], needs: "mileage" }];
      const body = String(input) === "/api/calendar/events" ? [SHOW] : String(input) === "/api/show-jobs" ? jobs : [];
      return new Response(JSON.stringify(body));
    }),
  );
  render(<ShowDayTodos onTodosAdded={() => undefined} canChange />);
  expect(await screen.findByText("Deposit (TEST show)")).toBeInTheDocument();
  expect(screen.queryByText("Mileage (TEST show)")).toBeNull();
  setFeaturesOff([]);
});

it("suggests nobody in place of someone who left, also while a to-do of theirs is still open", async () => {
  const sam = { name: "Sam (Lucas)", color: "#475569" };
  setTeam({
    members: [
      { ...sam, id: "Lucas", active: false },
      { ...sam, id: "Sam", name: "Sam (Sam)", active: true },
    ],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const body = String(input) === "/api/calendar/events" ? [SHOW] : String(input) === "/api/show-jobs" ? JOBS : [];
      return new Response(JSON.stringify(body));
    }),
  );
  render(<ShowDayTodos onTodosAdded={() => undefined} canChange />);
  const who = await screen.findByLabelText("Who does: Ship (TEST show)");
  expect(who).toHaveValue("");
  expect(who).toHaveTextContent("Pick whoSam (Sam)");
  expect(who).not.toHaveTextContent("Lucas");
  expect(screen.getByRole("button", { name: "Add all" })).toBeDisabled();
});

it("says who can't be picked any more, and puts nobody else in their place", async () => {
  setTeam({
    members: [
      { id: "Casey-two", name: "Casey (Casey-two)", color: "#475569", active: false },
      { id: "Casey-one", name: "Casey (Casey-one)", color: "#475569", active: true },
    ],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      const body =
        path === "/api/calendar/events"
          ? [SHOW]
          : path === "/api/show-jobs"
            ? [{ id: 1, job: "Cash box", owner: "Casey-two", due_after: 0 }]
            : [];
      return new Response(JSON.stringify(body));
    }),
  );
  render(<ShowDayTodos onTodosAdded={() => undefined} canChange />);
  expect(await screen.findByText(/Casey \(Casey-two\) can't be picked any more/)).toBeInTheDocument();
  expect(screen.getByRole("combobox")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Add all" })).toBeDisabled();
});
