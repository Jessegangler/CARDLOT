/** Each sport's teams for the Team box (#484), from GET /api/inventory/teams. */

import { getJson } from "../../../lib/apiClient";

export interface Team {
  team: string;
  nickname: string;
}
export type TeamsBySport = Record<string, Team[]>;

export const loadTeams = () => getJson<TeamsBySport>("/api/inventory/teams");

const isNamed = (teams: Team[], name: string) =>
  teams.some(({ team, nickname }) => [team, nickname].some((each) => each.toLowerCase() === name));

/** A team that belongs to another sport. A name that no list has (an old or local team) never counts. */
export function wrongSport(teams: TeamsBySport | null, sport: string, value: string): boolean {
  const name = value.trim().toLowerCase();
  if (!teams || !sport || !name || sport === "Multi-sport") return false;
  return !isNamed(teams[sport] ?? [], name) && Object.values(teams).some((each) => isNamed(each, name));
}
