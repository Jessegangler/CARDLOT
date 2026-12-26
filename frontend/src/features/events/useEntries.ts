// The sale, buy and trade being typed at a show, and the ones on their way to the server. "Sold", "Buy" and "Trade"
// clear the screen at once and save in the background, one after the other. Without a connection they wait, and go by
// themselves when it is back. What is half typed is saved on the server too, so another device can go on with it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, isLost } from "../../lib/apiClient";
import { buyToSend, emptyBuy, lotFor, spelledBefore } from "../inventory/showMode/buyLogic";
import { emptyDraft, toSend } from "../inventory/showMode/saleLogic";
import { bookBuy, bookSale, bookTrade } from "../inventory/showMode/showModeApi";
import { hasSaved, type OpenShow, type UnfinishedEntry } from "../inventory/showMode/showModeLogic";
import { tradedCards } from "../inventory/trade/tradeApi";
import type { Update } from "./CardShowPage";
import {
  emptyTrade,
  isStarted,
  keepEntries,
  keptEntries,
  KINDS,
  openedHere,
  stillWaiting,
  thisDevice,
  type Drafts,
  type EntryKind,
  type KeepResult,
  type KeptEntries,
  type WaitingEntry,
} from "./entries";
import { dropDraft, loadShow, saveDraft } from "./eventsApi";

const TYPING_PAUSE_MS = 800;
const KEEP_AGAIN_MS = 5000;

export interface Entries {
  drafts: Drafts;
  change: <Kind extends EntryKind>(kind: Kind, part: Partial<Drafts[Kind]>) => void;
  clear: (kind: EntryKind) => void;
  waiting: WaitingEntry[];
  /** False when this browser's storage is blocked or full, so entries are only safe once the server has them. */
  isKept: boolean;
  /** The ids of the entries that are only on this screen: a reload would lose them. */
  onlyHere: string[];
  /** Tries to keep them on this device again. It also does so by itself. */
  keepAgain: () => void;
  hideCosts: boolean;
  setHideCosts: (hide: boolean) => void;
  /** Done on the screen: it goes to the server now, or as soon as there is a connection. */
  finish: <Kind extends EntryKind>(kind: Kind, last?: Partial<Drafts[Kind]>) => void;
  tryAgain: (entry: WaitingEntry) => void;
  /** Opens one the server refused again, filled in. */
  fix: (entry: WaitingEntry) => void;
  /** Goes on here with one that was started on another device. */
  takeOver: (entry: UnfinishedEntry) => Promise<void>;
}

/** The next one after `kind` is done. The vendor stays, ready for the next cards from the same table. */
function next(kind: EntryKind, drafts: Drafts): Drafts {
  if (kind === "sale") return { ...drafts, sale: emptyDraft() };
  if (kind === "buy") return { ...drafts, buy: emptyBuy(drafts.buy.vendor.trim()) };
  return { ...drafts, trade: emptyTrade() };
}

export function useEntries(show: OpenShow, update: Update): Entries {
  const showId = show.id;
  const [kept, setKept] = useState<KeptEntries>(() => keptEntries(showId));
  const { drafts, hideCosts } = kept;
  const waiting = useMemo(() => stillWaiting(kept.waiting, show), [kept.waiting, show]);
  // The server has one whose answer got lost. Forget it for good: only hidden, it would be sent again, and booked again,
  // as soon as someone undoes or changes that sale.
  if (waiting.length < kept.waiting.length) setKept((now) => ({ ...now, waiting: stillWaiting(now.waiting, show) }));

  const setDrafts = useCallback((change: (drafts: Drafts) => Drafts) => {
    setKept((now) => ({ ...now, drafts: change(now.drafts) }));
  }, []);
  const setWaiting = useCallback((change: (waiting: WaitingEntry[]) => WaitingEntry[]) => {
    setKept((now) => ({ ...now, waiting: change(now.waiting) }));
  }, []);

  const sending = useRef(false);
  /** Sends what waits, in order. Stops when there is no connection: the next look at the show starts it again. */
  const sendAll = useCallback(
    async (entries: WaitingEntry[]) => {
      if (sending.current) return;
      sending.current = true;
      let now = show;
      for (const entry of entries) {
        const { id } = entry.draft;
        try {
          now = await book(now, entry, update);
          setWaiting((all) => all.filter((each) => each.draft.id !== id));
        } catch (error) {
          if (error instanceof ApiError && isLost(error.status)) break;
          const problem = error instanceof Error ? error.message : "It isn't saved.";
          setWaiting((all) => all.map((each) => (each.draft.id === id ? { ...each, problem } : each)));
        }
      }
      sending.current = false;
    },
    [setWaiting, show, update],
  );
  useEffect(() => {
    // Also after every look at the show, which works again once the connection is back.
    const ready = waiting.filter((entry) => !entry.problem);
    // It only sets state after the server answered, which this rule does not see.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ready.length) void sendAll(ready);
  }, [waiting, sendAll]);

  // It was booked although its answer got lost, or someone goes on with it on another device: empty the boxes here.
  const { device_id } = thisDevice();
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const elsewhere = (id: string) =>
    savedIds.includes(id) && show.drafts.some((each) => each.client_id === id && each.device_id !== device_id);
  const gone = KINDS.filter((kind) => hasSaved(show, drafts[kind].id) || elsewhere(drafts[kind].id));
  if (gone.length) setDrafts((now) => gone.reduce((all, kind) => next(kind, all), now));

  const markSaved = useCallback((id: string) => setSavedIds((ids) => (ids.includes(id) ? ids : [...ids, id])), []);
  const isSaleOnServer = useSavedDraft("sale", drafts, show, markSaved);
  const isBuyOnServer = useSavedDraft("buy", drafts, show, markSaved);
  const isTradeOnServer = useSavedDraft("trade", drafts, show, markSaved);
  const { isKept, onlyHere, keepAgain } = useKept(kept, [
    isSaleOnServer ? drafts.sale.id : "",
    isBuyOnServer ? drafts.buy.id : "",
    isTradeOnServer ? drafts.trade.id : "",
  ]);

  return {
    drafts,
    change: (kind, part) => setDrafts((now) => ({ ...now, [kind]: { ...now[kind], ...part } })),
    // The same id, so the server's copy goes too.
    clear: (kind) =>
      setDrafts((now) => {
        const empty = next(kind, now);
        return { ...now, [kind]: { ...empty[kind], id: now[kind].id } };
      }),
    waiting,
    isKept,
    onlyHere,
    keepAgain,
    hideCosts,
    setHideCosts: (hide) => setKept((now) => ({ ...now, hideCosts: hide })),
    finish: (kind, last) =>
      setKept((now) => ({
        ...now,
        drafts: next(kind, now.drafts),
        waiting: [...now.waiting, { kind, draft: { ...now.drafts[kind], ...last }, problem: "" } as WaitingEntry],
      })),
    tryAgain: ({ draft }) =>
      setWaiting((all) => all.map((each) => (each.draft.id === draft.id ? { ...each, problem: "" } : each))),
    fix: ({ kind, draft }) =>
      setKept((now) => ({
        ...now,
        drafts: { ...now.drafts, [kind]: draft },
        waiting: now.waiting.filter((each) => each.draft.id !== draft.id),
      })),
    takeOver: async (entry) => {
      const opened = openedHere(entry);
      if (!opened) throw new Error("This one can't be opened here. Finish it on the device it was started on.");
      await update(async () => {
        await saveDraft(showId, entry.client_id, { ...entry, ...thisDevice(), take_over: true });
        return loadShow(showId);
      });
      setDrafts((now) => ({ ...now, ...opened }));
    },
  };
}

/** Keeps the entries on this device after each change. While that fails it tries again every few seconds, for when there
 * is room again or the storage is allowed. */
function useKept(kept: KeptEntries, onServer: string[]) {
  const [result, setResult] = useState<KeepResult>({ isKept: true, onlyHere: [] });
  const [attempt, setAttempt] = useState(0);
  const keepAgain = useCallback(() => setAttempt((now) => now + 1), []);
  const serverHas = onServer.join(" ");
  useEffect(() => {
    // Only the browser knows whether it could keep them.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResult(keepEntries(kept, serverHas.split(" ")));
  }, [kept, serverHas, attempt]);
  useEffect(() => {
    if (result.isKept) return;
    const timer = setInterval(keepAgain, KEEP_AGAIN_MS);
    return () => clearInterval(timer);
  }, [result.isKept, keepAgain]);
  return { ...result, keepAgain };
}

/** Saves what is typed a moment after each change, and deletes it when the boxes are emptied. Gives back whether the
 * server has it as it is now. */
function useSavedDraft(kind: EntryKind, drafts: Drafts, show: OpenShow, onSaved: (id: string) => void): boolean {
  const draft = drafts[kind];
  const content = isStarted(kind, drafts) ? JSON.stringify(draft) : "";
  const [saved, setSaved] = useState({ id: "", content: "" });
  const before = saved.id === draft.id ? saved.content : "";
  const showId = show.id;
  useEffect(() => {
    if (content === before) return;
    const timer = setTimeout(async () => {
      const device = thisDevice();
      try {
        if (content) await saveDraft(showId, draft.id, { kind, content: JSON.parse(content), ...device });
        else await dropDraft(showId, draft.id, device.device_id);
        setSaved({ id: draft.id, content });
        if (content) onSaved(draft.id);
      } catch {
        // It is still on the screen. The next change, or the next look at the show, tries again.
      }
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
    // `show` is new after each look at it.
  }, [kind, draft.id, content, before, showId, show, onSaved]);
  return content !== "" && content === before;
}

async function book(show: OpenShow, entry: WaitingEntry, update: Update): Promise<OpenShow> {
  if (entry.kind === "sale") return update(() => bookSale(show.id, toSend(entry.draft, show.tax)));
  if (entry.kind === "buy") return update(() => bookBuy(show.id, buyToSend(entry.draft, show)));
  const { id, vendor, trade } = entry.draft;
  const from = { vendor: spelledBefore(show, vendor), lot: lotFor(show, vendor) };
  return update(() => bookTrade(show.id, { client_id: id, ...from, ...tradedCards(trade) }));
}
