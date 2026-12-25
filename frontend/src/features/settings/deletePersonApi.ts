/** "Delete a person's data" (backend routes/person_data.py). Only the owner may call these; the server checks. */

import { postJson } from "../../lib/apiClient";

const PERSON_DATA = "/api/person-data";

export interface PersonPlace {
  key: string;
  /** "Booked entry", "Bank line", "History" and so on. */
  where: string;
  /** The words around the name. */
  text: string;
  /** False when it may be a player's name on a card instead. */
  sure: boolean;
}

export interface PersonFound {
  places: PersonPlace[];
  /** Lots and piles with the name, which only a person can rename. */
  rename_by_hand: string[];
}

/** Changes nothing. */
export const findPerson = (name: string) => postJson<PersonFound>(`${PERSON_DATA}/find`, { name });

/** `left` is where the name still is afterwards. */
export const deletePerson = (name: string, keys: string[]) =>
  postJson<{ changed: number; left: PersonFound }>(`${PERSON_DATA}/delete`, { name, keys });
