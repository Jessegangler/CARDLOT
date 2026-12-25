/** Each sport's teams for the Team box (#484), from GET /api/inventory/teams. */

import { getJson } from "../../../lib/apiClient";
import { MULTI_SPORT, SPORTS } from "./cardEditLogic";

export interface Team {
  team: string;
  nickname: string;
}
export type TeamsBySport = Record<string, Team[]>;

export const loadTeams = () => getJson<TeamsBySport>("/api/inventory/teams");

const isNamed = (teams: Team[], name: string) =>
  teams.some(({ team, nickname }) => [team, nickname].some((each) => each.toLowerCase() === name));

/** A team that belongs to another sport. A name that no list has (an old or local team) never counts, and neither does
 * a sport we don't know, from someone's spreadsheet. `is_wrong_sport` in the backend's card_title.py says the same. */
export function wrongSport(teams: TeamsBySport | null, sport: string, value: string): boolean {
  const name = value.trim().toLowerCase();
  const known = SPORTS.some((each) => each.name === sport);
  if (!teams || !sport || !known || !name || sport === MULTI_SPORT) return false;
  return !isNamed(teams[sport] ?? [], name) && Object.values(teams).some((each) => isNamed(each, name));
}
