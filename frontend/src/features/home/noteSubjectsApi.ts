// The subjects a shop sorts its sticky notes by (#515): backend/cardlot/routes/note_subjects.py.

import { getJson, patchJson, postJson, putJson } from "../../lib/apiClient";

export interface NoteSubject {
  id: number;
  name: string;
  archived: boolean;
}

const PATH = "/api/note-subjects";

export const loadSubjects = () => getJson<NoteSubject[]>(PATH);
export const addSubject = (name: string) => postJson<NoteSubject>(PATH, { name });
export const changeSubject = (id: number, changes: { name?: string; archived?: boolean }) =>
  patchJson<NoteSubject>(`${PATH}/${id}`, changes);
export const orderSubjects = (ids: number[]) => putJson<NoteSubject[]>(`${PATH}/order`, { ids });

/** "all", "none" for notes without a subject, or a subject's id. */
export type SubjectFilter = "all" | "none" | number;

export function matchesSubject(subjectId: number | null | undefined, filter: SubjectFilter): boolean {
  if (filter === "all") return true;
  return filter === "none" ? !subjectId : subjectId === filter;
}

/** The subjects to filter by: those in use, and an archived one while a note still has it. */
export function filterSubjects(subjects: NoteSubject[], used: (number | null | undefined)[]): NoteSubject[] {
  return subjects.filter((subject) => !subject.archived || used.includes(subject.id));
}
