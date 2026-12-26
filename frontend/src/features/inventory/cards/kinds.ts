/**
 * What an item is (#436): a sports card, a card of a trading card game such as Pokémon, a sealed box or pack, or another
 * card. It decides which boxes a form shows and what they are called. A game card keeps its character in `player` and
 * its game in `sport`, so searching, filters and figures work for it as they do for a sports card. Pure, but for the
 * list of kinds this business sells.
 */

import type { FlagFact, TextFact } from "./cardFacts";

export type CardKind = "sports" | "game" | "sealed_box" | "sealed_pack" | "other";

/** As the server names them (KIND_WORDS in backend/cardlot/services/export_sheets.py). */
export const KIND_WORDS: Record<CardKind, string> = {
  sports: "Sports card",
  game: "Trading card game",
  sealed_box: "Sealed box",
  sealed_pack: "Sealed pack",
  other: "Other card",
};
export const KINDS = Object.keys(KIND_WORDS) as CardKind[];

let sold: CardKind[] = ["sports"];

/** Called with the saved business details whenever they are loaded or saved. */
export function setKindsSold(kinds: readonly string[] | undefined): void {
  const known = KINDS.filter((kind) => kinds?.includes(kind));
  sold = known.length ? known : ["sports"];
}

/** The kinds the business sells. `current`, the card's own, stays on the list though it isn't one of them. */
export const offeredKinds = (current?: CardKind): CardKind[] =>
  KINDS.filter((kind) => kind === current || sold.includes(kind));

/** What a new card is until someone says otherwise. */
export const usualKind = (): CardKind => sold[0];

/** A business that sells only sports cards never sees the question, except on a card that is something else. */
export const asksKind = (current: CardKind = "sports"): boolean => offeredKinds(current).length > 1;

export const isSealed = (kind: CardKind): boolean => kind === "sealed_box" || kind === "sealed_pack";

type Fact = TextFact | FlagFact;

const ONLY_SPORTS: Fact[] = ["team", "insert_name", "is_rookie", "is_relic", "is_color_match", "is_number_match"];
const ONLY_SINGLE_CARDS: Fact[] = [
  "player",
  "card_number",
  "variation",
  "numbered_answer",
  "print_run",
  "is_autographed",
  "graded_answer",
  "grader",
  "grade",
  "cert_number",
  "condition",
];

/** Whether a form asks for it. */
export function hasFact(kind: CardKind, name: Fact): boolean {
  if (name === "language") return kind !== "sports";
  if (kind === "sports") return true;
  return !ONLY_SPORTS.includes(name) && !(isSealed(kind) && ONLY_SINGLE_CARDS.includes(name));
}

/** Another card, such as Marvel, is of no sport and of no game. */
export const hasSport = (kind: CardKind): boolean => kind !== "other";

export function sportLabel(kind: CardKind): string {
  if (kind === "game") return "Game";
  return isSealed(kind) ? "Sport or game" : "Sport";
}

export const playerLabel = (kind: CardKind): string => (kind === "sports" ? "Player" : "Character");

/** The best known games. Another one goes on the business's own list of sports and games. */
export const GAMES = [
  "Pokémon",
  "Magic: The Gathering",
  "Yu-Gi-Oh!",
  "One Piece",
  "Disney Lorcana",
  "Dragon Ball",
  "Digimon",
  "Star Wars: Unlimited",
  "Flesh and Blood",
  "Weiss Schwarz",
];
export const GAME_ICON = "🎴";
