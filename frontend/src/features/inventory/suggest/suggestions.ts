/**
 * What the suggestion boxes ask the server for (backend routes/inventory.py and routes/names.py), and how the answers
 * become suggestions. The server picks and orders the matches.
 */

import { getJson } from "../../../lib/apiClient";
import { loadTitleSuggestions, type CardStatus, type TitleSuggestion } from "../cards/cardsApi";
import { playerInTitle } from "../playerInTitle";
import type { Suggestion } from "./SuggestBox";

/** Players are read out of titles, and many titles can be the same player's, so more of them are asked for. */
const TITLES_TO_FIND_PLAYERS_IN = 100;
const PLAYERS_SHOWN = 8;

export const cardCount = (cards: number) => (cards === 1 ? "1 card" : `${cards} cards`);

export const titleSuggestion = ({ title, cards }: TitleSuggestion): Suggestion => ({ title, note: cardCount(cards) });

/** Titles already in inventory, whatever their status. Nothing for a bare year or number: it would match everything. */
export async function suggestTitles(text: string): Promise<Suggestion[]> {
  if (!/\p{L}/u.test(text)) return [];
  return (await loadTitleSuggestions(text, [])).map(titleSuggestion);
}

/** Cards have no player of their own, so the names are the ones found in the titles that match. */
export async function suggestPlayers(text: string): Promise<Suggestion[]> {
  return playersInTitles(await loadTitleSuggestions(text, [], TITLES_TO_FIND_PLAYERS_IN), text);
}

/** The players whose name holds the text: names starting with it first, then the ones with the most cards. */
export function playersInTitles(titles: TitleSuggestion[], text: string): Suggestion[] {
  const wanted = text.toLowerCase();
  const players = new Map<string, { title: string; cards: number }>();
  for (const { title, cards } of titles) {
    const name = playerInTitle(title);
    const key = name.toLowerCase();
    if (!key.includes(wanted)) continue;
    players.set(key, { title: players.get(key)?.title ?? name, cards: (players.get(key)?.cards ?? 0) + cards });
  }
  const startsWithText = (name: string) => name.toLowerCase().startsWith(wanted);
  return [...players.values()]
    .sort((a, b) => Number(startsWithText(b.title)) - Number(startsWithText(a.title)) || b.cards - a.cards)
    .slice(0, PLAYERS_SHOWN)
    .map(titleSuggestion);
}

export type NameKind = "vendor" | "buyer";

export async function suggestNames(kind: NameKind, text: string): Promise<Suggestion[]> {
  const params = new URLSearchParams({ kind, search: text });
  const names = await getJson<{ name: string; times_used: number }[]>(`/api/names/suggestions?${params.toString()}`);
  return names.map(({ name, times_used: times }) => ({
    title: name,
    note: times === 0 ? "" : times === 1 ? "used once" : `used ${times} times`,
  }));
}

/** A card found by its serial or its title: the title is shown with the serial beside it. */
export interface SerialSuggestion extends Suggestion {
  serial: string;
}

export async function suggestCards(text: string, statuses: CardStatus[]): Promise<SerialSuggestion[]> {
  const params = new URLSearchParams({ search: text });
  for (const status of statuses) params.append("status", status);
  const path = `/api/inventory/cards/suggestions?${params.toString()}`;
  const cards = await getJson<{ serial: string; description: string }[]>(path);
  return cards.map(({ serial, description }) => ({ title: description, note: serial, alsoMatches: serial, serial }));
}
