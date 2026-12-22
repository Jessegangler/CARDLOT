/** Which recaps each partner has watched to the end, so their sticky note leaves their board. Kept in the browser. */

const WATCHED_KEY = "cardlot.recaps.watched";

/** The keys of the recaps each partner has watched. */
export type Watched = Record<string, string[]>;

export function readWatched(): Watched {
  try {
    return { ...JSON.parse(localStorage.getItem(WATCHED_KEY) ?? "{}") };
  } catch {
    // Unreadable or blocked storage: show the notes again.
    return {};
  }
}

/** The key of a card show's recap. A period has its own. */
export const showKey = (showId: number) => `show-${showId}`;

export function markWatched(person: string, key: string) {
  const watched = readWatched();
  const keys = watched[person] ?? [];
  if (keys.includes(key)) return;
  localStorage.setItem(WATCHED_KEY, JSON.stringify({ ...watched, [person]: [...keys, key] }));
}
