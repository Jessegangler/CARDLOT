// The sales side of Show mode: the sale being typed, and the ones on their way to the server. "Sold" clears the screen at
// once and saves in the background, one after the other. A sale that can't be saved stays, with "Try again".

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../../lib/apiClient";
import { loadLowValueCards } from "../lowValue/lowValueApi";
import { bookSale, findCard, undoSale } from "./showModeApi";
import { hasSaved, type OpenShow, type ShowSale } from "./showModeLogic";
import {
  checkSale,
  draftOf,
  emptyDraft,
  keepSales,
  keptSales,
  pileCard,
  saleCard,
  toSend,
  type Draft,
  type KeptSales,
  type WaitingSale,
} from "./saleLogic";

export interface Sales {
  draft: Draft;
  setDraft: (change: Partial<Draft>) => void;
  waiting: WaitingSale[];
  /** The buyer can see the screen. */
  hideCosts: boolean;
  setHideCosts: (hide: boolean) => void;
  sell: () => void;
  tryAgain: (sale: WaitingSale) => void;
  /** Takes the sale back and opens it again, filled in. */
  fix: (sale: ShowSale) => Promise<void>;
  fixWaiting: (sale: WaitingSale) => Promise<void>;
}

/** `update` sends a change and shows the server's answer. */
export function useSales(show: OpenShow, update: (send: () => Promise<OpenShow>) => Promise<void>): Sales {
  const showId = show.id;
  const [kept, setKept] = useState<KeptSales>(() => keptSales(showId));
  useEffect(() => keepSales(kept), [kept]);
  // Saved although its answer got lost: the server has it, so it isn't waiting any more.
  const waiting = kept.waiting.filter((sale) => !hasSaved(show, sale.draft.id));
  const queue = useRef(Promise.resolve());

  const setWaiting = useCallback((change: (waiting: WaitingSale[]) => WaitingSale[]) => {
    setKept((now) => ({ ...now, waiting: change(now.waiting) }));
  }, []);
  const send = useCallback(
    (draft: Draft) => {
      const drop = (sales: WaitingSale[]) => sales.filter((sale) => sale.draft.id !== draft.id);
      const mark = (problem: string) =>
        setWaiting((sales) => sales.map((sale) => (sale.draft.id === draft.id ? { draft, problem } : sale)));
      mark("");
      queue.current = queue.current.then(async () => {
        try {
          await update(() => bookSale(showId, toSend(draft)));
          setWaiting(drop);
        } catch (error) {
          mark(error instanceof ApiError ? error.message : "It isn't saved.");
        }
      });
    },
    [setWaiting, showId, update],
  );

  const started = useRef(false);
  useEffect(() => {
    // The page was refreshed while these were on their way.
    if (started.current) return;
    started.current = true;
    for (const sale of kept.waiting) if (!sale.problem) send(sale.draft);
  }, [kept.waiting, send]);

  const setDraft = (change: Partial<Draft>) => setKept((now) => ({ ...now, draft: { ...now.draft, ...change } }));

  return {
    draft: kept.draft,
    setDraft,
    waiting,
    hideCosts: kept.hideCosts,
    setHideCosts: (hideCosts) => setKept((now) => ({ ...now, hideCosts })),
    sell: () => {
      const { draft } = kept;
      if (checkSale(draft).problem) return;
      setKept((now) => ({ ...now, draft: emptyDraft(), waiting: [...now.waiting, { draft, problem: "" }] }));
      send(draft);
    },
    tryAgain: (sale) => send(sale.draft),
    fix: async (sale) => {
      await update(() => undoSale(showId, sale.client_id));
      const pile = sale.lines.some((line) => !line.serial) ? await loadLowValueCards() : null;
      const cards = await Promise.all(
        sale.lines.map(async (line) =>
          pile && !line.serial
            ? pileCard(pile, line.count, line.description, line.paid_cents)
            : saleCard(await findCard(line.serial), line.paid_cents),
        ),
      );
      setDraft(draftOf(sale, cards));
    },
    fixWaiting: async (sale) => {
      // It may have been saved after all.
      await update(() => undoSale(showId, sale.draft.id));
      setWaiting((sales) => sales.filter((each) => each !== sale && each.draft.id !== sale.draft.id));
      setDraft({ ...sale.draft, id: emptyDraft().id });
    },
  };
}
