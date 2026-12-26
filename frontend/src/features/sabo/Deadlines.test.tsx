import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadEvents, loadPaperDates } from "../calendar/calendarApi";
import { BLANK_FORM, dayKey } from "../calendar/events";
import { setTeam } from "../../lib/team";
import { addTodo, loadBoard } from "../home/todosApi";
import { Deadlines } from "./Deadlines";

vi.mock("../calendar/calendarApi", async (original) => ({
  ...(await original<typeof import("../calendar/calendarApi")>()),
  loadEvents: vi.fn(),
  loadPaperDates: vi.fn(),
}));
vi.mock("../home/todosApi", () => ({ addTodo: vi.fn(), loadBoard: vi.fn() }));

describe("Deadlines", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("adds nothing until a partner is picked and the button pressed", async () => {
    setTeam({ members: [{ id: "Lucas", name: "Lucas T.", color: "#1f4fd1", active: true }] });
    const now = new Date();
    const start = dayKey(now.getFullYear(), now.getMonth(), now.getDate());
    vi.mocked(loadEvents).mockResolvedValue([{ ...BLANK_FORM, title: "Test filing", type: "tax", start }]);
    vi.mocked(loadPaperDates).mockResolvedValue([]);
    vi.mocked(loadBoard).mockResolvedValue({ tasks: {}, notes: [] });
    render(<Deadlines canChange onTodosAdded={() => undefined} />);

    fireEvent.click(await screen.findByRole("button", { name: /Test filing/ }));
    const add = screen.getByRole("button", { name: "Add to to-dos" });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Whose to-dos"), { target: { value: "Lucas" } });
    await waitFor(() => expect(add).toBeEnabled());
    expect(addTodo).not.toHaveBeenCalled();

    fireEvent.click(add);
    await waitFor(() => expect(addTodo).toHaveBeenCalledTimes(3));
    expect(vi.mocked(addTodo).mock.calls[0]).toEqual([
      "Lucas",
      expect.stringContaining("Test filing"),
      "",
      false,
      expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
    ]);
  });
});
