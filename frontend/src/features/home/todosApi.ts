// Home's to-do lists and sticky notes, kept on the server so every partner sees them:
// backend/cardlot/routes/todos.py (#149). The mappers turn the server's rows into the shapes Home draws.

import { deleteJson, getJson, patchJson, postJson } from "../../lib/apiClient";

export const PARTNERS = ["Jesse", "Lucas", "Jaren"] as const;

export interface ServerTodo {
  id: number;
  /** The suggestion it was made from, such as a show job. */
  made_for?: string | null;
  owner: string;
  text: string;
  due: string | null;
  from_name: string;
  from_note: boolean;
  done_at: string | null;
  created_at: string;
}

export interface ServerNote {
  id: number;
  to_name: string;
  from_name: string;
  text: string;
  x: number;
  y: number;
  rot: number;
  subject_id: number | null;
  created_at: string;
}

/** A to-do as Home draws it. `askDue` is only on the screen, while its finish-by date is being picked. */
export interface HomeTask {
  id: number;
  madeFor?: string;
  text: string;
  from: string;
  fromNote: boolean;
  due: string;
  isDone: boolean;
  /** When it was crossed off. */
  doneAt?: string;
  askDue?: boolean;
  /** For one just made from a note: what it is called on the screen, also after it has its number. */
  key?: string;
}

export interface HomeNote {
  id: number;
  /** Whose board it is on. A note its writer hasn't given yet is still on the writer's. */
  board: string;
  to: string;
  from: string;
  text: string;
  x: number;
  y: number;
  rot: number;
  subjectId?: number | null;
  /** The note this one replaces when it is given to someone else, so it may keep an archived subject. */
  handedFrom?: number;
  /** Being written in, by who wrote it. */
  editing?: boolean;
  /** Someone else's note, opened to read and use. */
  open?: boolean;
  fresh?: boolean;
  /** Being saved for the first time. */
  saving?: boolean;
  /** What was last sent to the server (contentOf in viewModel.js), while the note is written in. */
  kept?: string;
}

export function taskOf(todo: ServerTodo): HomeTask {
  return {
    id: todo.id,
    madeFor: todo.made_for ?? undefined,
    text: todo.text,
    from: todo.from_name,
    fromNote: todo.from_note,
    due: todo.due ?? "",
    isDone: todo.done_at !== null,
    doneAt: todo.done_at ?? undefined,
  };
}

export function noteOf(note: ServerNote): HomeNote {
  return {
    id: note.id,
    board: note.to_name,
    to: note.to_name,
    from: note.from_name,
    text: note.text,
    x: note.x,
    y: note.y,
    rot: note.rot,
    subjectId: note.subject_id,
  };
}

/** Every partner's list, each with its to-dos in the order they were made. */
export function tasksByOwner(todos: ServerTodo[]): Record<string, HomeTask[]> {
  const lists: Record<string, HomeTask[]> = Object.fromEntries(PARTNERS.map((name) => [name, []]));
  for (const todo of todos) (lists[todo.owner] ??= []).push(taskOf(todo));
  return lists;
}

export async function loadBoard(): Promise<{ tasks: Record<string, HomeTask[]>; notes: HomeNote[] }> {
  const [todos, notes] = await Promise.all([getJson<ServerTodo[]>("/api/tasks"), getJson<ServerNote[]>("/api/notes")]);
  return { tasks: tasksByOwner(todos), notes: notes.map(noteOf) };
}

export interface TodoChanges {
  text?: string;
  due?: string | null;
  done?: boolean;
  owner?: string;
}

/** `due` is yyyy-mm-dd; without one the to-do has no finish-by date yet. */
export function addTodo(
  owner: string,
  text: string,
  fromName = "",
  fromNote = false,
  due?: string,
  madeFor?: string,
): Promise<ServerTodo> {
  return postJson<ServerTodo>("/api/tasks", {
    owner,
    text,
    due,
    from_name: fromName,
    from_note: fromNote,
    made_for: madeFor,
  });
}

export function changeTodo(id: number, changes: TodoChanges): Promise<ServerTodo> {
  return patchJson<ServerTodo>(`/api/tasks/${id}`, changes);
}

export function addNote(note: Omit<HomeNote, "id" | "board">): Promise<ServerNote> {
  const { to, from, text, x, y, rot } = note;
  return postJson<ServerNote>("/api/notes", {
    to_name: to,
    from_name: from,
    text,
    x: Math.round(x),
    y: Math.round(y),
    rot,
    subject_id: note.subjectId,
    handed_from: note.handedFrom,
  });
}

export function changeNote(
  id: number,
  changes: { text?: string; x?: number; y?: number; rot?: number; subject_id?: number | null },
) {
  const rounded = Object.fromEntries(
    Object.entries(changes).map(([key, value]) => [key, typeof value === "number" ? Math.round(value) : value]),
  );
  return patchJson<ServerNote>(`/api/notes/${id}`, rounded);
}

export function deleteNote(id: number): Promise<{ deleted: boolean }> {
  return deleteJson<{ deleted: boolean }>(`/api/notes/${id}`);
}
