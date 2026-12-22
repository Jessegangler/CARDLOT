import { afterEach, describe, expect, it, vi } from "vitest";
import { addNote, changeNote, loadBoard, tasksByOwner, type ServerTodo } from "./todosApi";

const todo: ServerTodo = {
  id: 4,
  owner: "Lucas",
  text: "Ship TEST order",
  due: "2026-12-30",
  from_name: "Jesse",
  from_note: true,
  done_at: null,
  created_at: "2026-12-22T15:00:00Z",
};

function server(replies: Record<string, unknown>) {
  const fetchMock = vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
    const body = replies[String(input).replace(/\?.*$/, "")] ?? {};
    return Promise.resolve(new Response(JSON.stringify(body)));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("Home's to-dos and notes on the server", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("puts each to-do in its partner's list, done or not", () => {
    const lists = tasksByOwner([todo, { ...todo, id: 5, owner: "Jaren", done_at: "2026-12-22T16:00:00Z" }]);
    expect(lists.Lucas).toEqual([
      { id: 4, text: "Ship TEST order", from: "Jesse", fromNote: true, due: "2026-12-30", isDone: false },
    ]);
    expect(lists.Jaren[0].isDone).toBe(true);
    expect(lists.Jesse).toEqual([]);
  });

  it("loads the board", async () => {
    const note = {
      id: 2,
      to_name: "Jesse",
      from_name: "Lucas",
      text: "Call TEST",
      x: 40,
      y: 50,
      rot: 2,
      created_at: "",
    };
    server({ "/api/tasks": [todo], "/api/notes": [note] });
    const board = await loadBoard();
    expect(board.tasks.Lucas).toHaveLength(1);
    expect(board.notes).toEqual([
      { id: 2, board: "Jesse", to: "Jesse", from: "Lucas", text: "Call TEST", x: 40, y: 50, rot: 2 },
    ]);
  });

  it("sends whole pixels for a note's place", async () => {
    const fetchMock = server({});
    await addNote({ to: "Jesse", from: "Lucas", text: "TEST", x: 40.6, y: 12.2, rot: 1 });
    await changeNote(2, { x: 99.5, text: "TEST two" });
    const sent = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(sent).toEqual([
      { to_name: "Jesse", from_name: "Lucas", text: "TEST", x: 41, y: 12, rot: 1 },
      { x: 100, text: "TEST two" },
    ]);
  });
});
