// The first start of a new business (#441): backend/cardlot/routes/first_start.py.

import { useEffect, useState } from "react";
import { ownKey } from "../../lib/account";
import { getJson, postJson, putJson } from "../../lib/apiClient";
import { setFirstStart, type FirstStartShown } from "../../lib/firstStart";

export type StepKey = "cards" | "ebay" | "bank" | "balances" | "people" | "accountant" | "sale";
/** What they did with a step that isn't done yet. */
export type Put = "open" | "later" | "skipped";

export interface SetupStep {
  key: StepKey;
  is_done: boolean;
  put: Put;
}

export interface FirstStart {
  show: FirstStartShown;
  /** From 1. */
  page: number;
  came_from: string;
  /** What is ticked under "What do you do?". */
  used: string[];
  steps: SetupStep[];
}

export interface Uses {
  used: string[];
  sells_sports: boolean;
  other_cards: string[];
}

const FIRST = "/api/first-start";

function keep(now: FirstStart): FirstStart {
  setFirstStart(now.show);
  return now;
}

export const loadFirstStart = () => getJson<FirstStart>(FIRST).then(keep);
/** One past the last page finishes them. */
export const goToPage = (page: number) => putJson<FirstStart>(`${FIRST}/page`, { page }).then(keep);
export const saveUses = (uses: Uses) => putJson<FirstStart>(`${FIRST}/what-we-do`, uses);
export const saveCameFrom = (came_from: string) => putJson<FirstStart>(`${FIRST}/came-from`, { came_from });
export const putStep = (key: StepKey, put: Put) => putJson<FirstStart>(`${FIRST}/steps/${key}`, { put });
export const closeList = () => postJson<FirstStart>(`${FIRST}/close`, {}).then(keep);

const draftKey = (name: string) => ownKey(`cardlot.first-start.${name}`);

function readDraft<T>(name: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(draftKey(name)) ?? "null") as T | null;
  } catch {
    return null;
  }
}

/** Answers that were typed and not saved yet stay in this browser, so closing it loses nothing. */
export function useDraft<T>(name: string, start: () => T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => readDraft<T>(name) ?? start());
  useEffect(() => {
    try {
      localStorage.setItem(draftKey(name), JSON.stringify(value));
    } catch {
      // No room or no permission: only what wasn't saved yet could be lost.
    }
  }, [name, value]);
  return [value, setValue];
}

const DRAFTS = ["business", "owners", "uses", "came-from"];

/** Everything is saved on the server now. */
export function forgetDrafts(): void {
  try {
    DRAFTS.forEach((name) => localStorage.removeItem(draftKey(name)));
  } catch {
    // Nothing was kept either.
  }
}
