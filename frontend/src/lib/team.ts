// The people with a board on Home (#439): everyone who can be given a to-do or a sticky note. Read from the server at
// sign-in and again with the board (home/viewModel.js, loadHomeBoard), and asked here by every screen that lets you pick someone.

import { getJson, putJson } from "./apiClient";

export interface TeamMember {
  /** What their to-dos and notes are saved under. Never shown, so it stays when the name changes. */
  id: string;
  name: string;
  color: string;
  /** False for who left, or may not change to-dos: their board stays while there is something open on it, and nothing
   * new is given to them. */
  active: boolean;
}

interface Team {
  members: TeamMember[];
  /** The colors to pick from. */
  colors: string[];
}

const NOBODY_YET: Team = { members: [], colors: [] };

let team = NOBODY_YET;

export function setTeam(loaded: Partial<Team> | null): void {
  team = { ...NOBODY_YET, ...loaded };
}

/** Every board on Home. To let someone pick a person, use teamToPick. */
export const homeTeam = (): TeamMember[] => team.members;

/** Who can be given a to-do or a note. */
export const teamToPick = (): TeamMember[] => team.members.filter((member) => member.active);

export const canBePicked = (id: string): boolean => teamToPick().some((member) => member.id === id);

export const boardColors = (): string[] => team.colors;

/** The name to show for whom a to-do or note is saved under. Someone who has no board any more keeps their id. */
export const nameOf = (id: string): string => team.members.find((member) => member.id === id)?.name ?? id;

export const colorOf = (id: string): string | undefined => team.members.find((member) => member.id === id)?.color;

/** The color of who did something, where only their name or username is known. */
export const colorOfName = (name: string): string | undefined =>
  colorOf(name) ?? team.members.find((member) => member.name === name)?.color;

export async function loadTeam(): Promise<void> {
  setTeam(await getJson<Team>("/api/team"));
}

export async function changeColor(id: string, color: string): Promise<void> {
  setTeam(await putJson<Team>(`/api/team/${encodeURIComponent(id)}/color`, { color }));
}
