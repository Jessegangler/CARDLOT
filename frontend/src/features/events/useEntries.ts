// The sale, buy and trade being typed at a show, and the ones on their way to the server. "Sold", "Buy" and "Trade"
// clear the screen at once and save in the background, one after the other. Without a connection they wait, and go by
// themselves when it is back. What is half typed is saved on the server too, so another device can go on with it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { putInLot } from "../inventory/cards/cardsApi";
import { buyToSend, emptyBuy } from "../inventory/showMode/buyLogic";
import { emptyDraft, toSend } from "../inventory/showMode/saleLogic";
import { bookBuy, bookSale, bookTrade } from "../inventory/showMode/showModeApi";
import { hasSaved, type OpenShow, type UnfinishedEntry } from "../inventory/showMode/showModeLogic";
import { vendorLot } from "../inventory/showMode/vendorLot";
import { tradedCards } from "../inventory/trade/tradeApi";
import type { Update } from "./CardShowPage";
import {
  emptyTrade,
  isLost,
  isStarted,
  keepEntries,
  keptEntries,
  KINDS,
  openedHere,
  stillWaiting,
  thisDevice,
  type Drafts,
  type EntryKind,
  type KeptEntries,
  type WaitingEntry,
} from "./entries";
import { dropDraft, loadShow, saveDraft } from "./eventsApi";

const TYPING_PAUSE_MS = 800;

export interface Entries {
  drafts: Drafts;
  change: <Kind extends EntryKind>(kind: Kind, part: Partial<Drafts[Kind]>) => void;
  clear: (kind: EntryKind) => void;
  waiting: WaitingEntry[];
  hideCosts: boolean;
  setHideCosts: (hide: boolean) => void;
  /** Done on the screen: it goes to the server now, or as soon as there is a connection. */
  finish: <Kind extends EntryKind>(kind: Kind, last?: Partial<Drafts[Kind]>) => void;
  tryAgain: (entry: WaitingEntry) => void;
  /** Opens one the server refused again, filled in. */
  fix: (entry: WaitingEntry) => void;
  /** Goes on here with one that was started on another device. */
  takeOver: (entry: UnfinishedEntry) => Promise<void>;
  /** Something went wrong after the entry was booked. */
  notice: string;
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
  const [notice, setNotice] = useState("");
  useEffect(() => keepEntries(kept), [kept]);
  const { drafts, hideCosts } = kept;
  const waiting = useMemo(() => stillWaiting(kept.waiting, show), [kept.waiting, show]);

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
          const sent = await book(now, entry, update);
          now = sent.show;
          setNotice(sent.notice);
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
  useSavedDraft("sale", drafts, show, markSaved);
  useSavedDraft("buy", drafts, show, markSaved);
  useSavedDraft("trade", drafts, show, markSaved);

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
    notice,
  };
}

/** Saves what is typed a moment after each change, and deletes it when the boxes are emptied. */
function useSavedDraft(kind: EntryKind, drafts: Drafts, show: OpenShow, onSaved: (id: string) => void) {
  const draft = drafts[kind];
  const content = isStarted(kind, drafts) ? JSON.stringify(draft) : "";
  const saved = useRef({ id: "", content: "" });
  const showId = show.id;
  useEffect(() => {
    const before = saved.current.id === draft.id ? saved.current.content : "";
    if (content === before) return;
    const timer = setTimeout(async () => {
      const device = thisDevice();
      try {
        if (content) await saveDraft(showId, draft.id, { kind, content: JSON.parse(content), ...device });
        else await dropDraft(showId, draft.id, device.device_id);
        saved.current = { id: draft.id, content };
        if (content) onSaved(draft.id);
      } catch {
        // This device still has it. The next change, or the next look at the show, tries again.
      }
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
    // `show` is new after each look at it.
  }, [kind, draft.id, content, showId, show, onSaved]);
}

/** Books one entry. Everything from one vendor at this show is one purchase, so several cards are a lot. */
async function book(show: OpenShow, entry: WaitingEntry, update: Update): Promise<{ show: OpenShow; notice: string }> {
  if (entry.kind === "sale") return { show: await update(() => bookSale(show.id, toSend(entry.draft))), notice: "" };
  const { draft } = entry;
  const count = entry.kind === "buy" ? buyToSend(entry.draft, "", "").cards.length : entry.draft.trade.cardsIn.length;
  const { vendor, lot, loose } = await vendorLot(show, draft.vendor, count);
  const booked = await update(() =>
    entry.kind === "buy"
      ? bookBuy(show.id, buyToSend(entry.draft, vendor, lot))
      : bookTrade(show.id, { client_id: draft.id, vendor, lot, ...tradedCards(entry.draft.trade) }),
  );
  if (loose.length === 0) return { show: booked, notice: "" };
  try {
    await putInLot(
      loose.map((card) => card.card_id),
      lot,
    );
  } catch {
    // Tried again with the next cards from this vendor.
    return { show: booked, notice: `It is booked, but an earlier card is not in the ${lot} lot yet.` };
  }
  return { show: await update(() => loadShow(show.id)).catch(() => booked), notice: "" };
}
