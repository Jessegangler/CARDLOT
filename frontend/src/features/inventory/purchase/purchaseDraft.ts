// A New Purchase that is half typed (#518), kept on the server for the person typing it: backend/cardlot/routes/
// purchase_drafts.py. Files can't be kept, so the draft only remembers which ones there were.

import { useEffect, useRef, useState } from "react";
import { ApiError, deleteJson, getJson, putJson } from "../../../lib/apiClient";
import { whoIsSeen } from "../../../lib/whoIsIn";
import { newEntry, type CardEntry } from "../addCards/cardEntryLogic";

const PATH = "/api/purchase-draft";
/** After the last key, so a word is one save. */
const WAIT_MS = 1000;
const TRY_AGAIN_MS = 10_000;

/** The last autosave, also of a form that was just closed: the next form asks for the draft after it. */
let sending: Promise<void> = Promise.resolve();

/** A card's boxes without its pictures. */
type KeptCard = Partial<CardEntry> & { hadPicture: boolean };

export interface DraftContent {
  vendor: string;
  cards: KeptCard[];
  hadReceipt: boolean;
  /** The other boxes on the form, by name. */
  [box: string]: unknown;
}

export interface FoundDraft {
  client_id: string;
  content: DraftContent;
  saved_at: string;
  /** The purchase itself was saved: only its receipt or pictures may be missing. */
  was_saved: boolean;
  /** The entry it was saved as, or null once somebody deleted that. */
  entry_id: number | null;
}

/** `missing`: the ids of cards whose picture was lost earlier and not picked again. */
export function keptCard(entry: CardEntry, missing: string[]): KeptCard {
  const { id, front, back, scan: _scan, scanError: _scanError, ...boxes } = entry;
  return { ...boxes, hadPicture: Boolean(front || back) || missing.includes(id) };
}

/** The cards as the form takes them, and the ids of those whose picture has to be picked again. */
export function resumedCards(cards: KeptCard[]): { entries: CardEntry[]; missing: string[] } {
  const entries = cards.map(({ hadPicture: _hadPicture, ...boxes }) => {
    const blank = newEntry();
    return { ...blank, ...boxes, facts: { ...blank.facts, ...boxes.facts } };
  });
  return { entries, missing: entries.filter((_, index) => cards[index].hadPicture).map((entry) => entry.id) };
}

export const dropDraft = (clientId: string) => deleteJson(`${PATH}/${clientId}`);

/** A refusal (4xx) says itself what to do. Otherwise only this page has what was typed. */
const wordsOf = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500
    ? error.message
    : `${error instanceof ApiError ? error.message : "Something went wrong."} Don't close this page.`;

/** Keeps `content` on the server a moment after each change. `paused` while the purchase itself is being saved. */
export function usePurchaseDraft(clientId: string, content: DraftContent, paused: boolean) {
  const text = JSON.stringify(content);
  /** An earlier draft, until the person resumes or discards it. */
  const [found, setFound] = useState<FoundDraft | null>(null);
  const [isReady, setReady] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [problem, setProblem] = useState("");
  /** In a row, since one worked. */
  const [failures, setFailures] = useState(0);
  /** What the server has. At first the empty form, which isn't worth keeping. */
  const kept = useRef(text);
  /** The person was warned that its entry was deleted, and chose to enter it again. Said once: a later deletion asks
   * again. */
  const entersAgain = useRef(false);
  /** Saves what is typed, if it isn't yet. The last one is called when the form closes. */
  const keepNow = useRef(() => {});

  useEffect(() => {
    // Someone else's half typed purchase isn't shown, and nothing is kept while looking as them.
    if (whoIsSeen()) return;
    sending
      .then(() => getJson<FoundDraft | null>(PATH))
      .then((draft) => setFound(draft?.client_id ? draft : null))
      .catch((error) => setProblem(wordsOf(error)))
      .finally(() => setReady(true));
  }, []);

  const mayKeep = isReady && !found && !paused;
  useEffect(() => {
    keepNow.current = () => {
      if (!mayKeep || text === kept.current) return;
      // One after the other, so an older one never arrives last.
      sending = sending.then(async () => {
        try {
          const answer = await putJson<{ saved_at: string }>(PATH, {
            client_id: clientId,
            content: JSON.parse(text),
            enter_again: entersAgain.current,
          });
          kept.current = text;
          entersAgain.current = false;
          setSavedAt(answer.saved_at);
          setProblem("");
          setFailures(0);
        } catch (error) {
          setProblem(wordsOf(error));
          setFailures((count) => count + 1);
        }
      });
    };
    const timer = setTimeout(() => keepNow.current(), failures ? TRY_AGAIN_MS : WAIT_MS);
    return () => clearTimeout(timer);
  }, [mayKeep, text, clientId, failures]);
  useEffect(() => () => keepNow.current(), []);

  return {
    found,
    savedAt,
    problem,
    /** The draft that was found is resumed, or gone. */
    settle: (isEnteredAgain = false) => {
      entersAgain.current = isEnteredAgain;
      setFound(null);
    },
    /** Everything is saved: the draft can go. */
    finish: async () => {
      keepNow.current = () => {};
      await sending;
      await dropDraft(clientId).catch(() => {}); // Left behind, it says the purchase was saved.
    },
  };
}
