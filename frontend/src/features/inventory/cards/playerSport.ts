/** Which of a player's cards a new sport goes on. Pure functions. */

import { MULTI_SPORT } from "./cardEditLogic";

/** The server refuses shorter names: they would match far too many titles. */
const SHORTEST_NAME = 3;

/** The name to send with a new sport, or null when the sport belongs on this one card only. */
export function playerToUpdate(sport: string, player: string): string | null {
  const name = player.trim();
  // A multi-sport card says nothing about the player's other cards, and neither does clearing the sport.
  if (sport === "" || sport === MULTI_SPORT || name.length < SHORTEST_NAME) return null;
  return name;
}
