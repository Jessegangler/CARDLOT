/**
 * What is typed at a card show and isn't in the books yet (#233): the sale, buy and trade on the screen, and the ones
 * waiting to be sent. This browser keeps them, so a refresh or a lost connection loses nothing. When it can't, the screen
 * says so (#558).
 */

import { ownKey } from "../../lib/account";
import { paymentName } from "../../lib/moneyAccounts";
import type { TaxRule } from "../../lib/salesTax";
import { parseDollarsToCents } from "../inventory/purchase/purchaseLogic";
import { checkBuy, emptyBuy, isTyped, type BuyDraft } from "../inventory/showMode/buyLogic";
import { checkSale, emptyDraft, lineName, type Draft } from "../inventory/showMode/saleLogic";
import {
  hasSaved,
  newClientId,
  SHOW_PAYMENT_LABELS,
  type OpenShow,
  type UnfinishedEntry,
} from "../inventory/showMode/showModeLogic";
import { BUY_PAYMENT_LABELS } from "../inventory/showMode/buyLogic";
import type { TradeInput } from "../inventory/trade/tradeLogic";

export interface TradeDraft {
  /** Made here, so sending it twice books it once. */
  id: string;
  vendor: string;
  trade: TradeInput;
}

export interface Drafts {
  sale: Draft;
  buy: BuyDraft;
  trade: TradeDraft;
}

export type EntryKind = keyof Drafts;
export const KINDS: EntryKind[] = ["sale", "buy", "trade"];

/** Done on the screen, but not in the books yet. `problem` is why the server refused it, or "" while it waits. */
export type WaitingEntry = { [Kind in EntryKind]: { kind: Kind; draft: Drafts[Kind]; problem: string } }[EntryKind];

export interface KeptEntries {
  showId: number;
  drafts: Drafts;
  waiting: WaitingEntry[];
  /** The buyer can see the screen. */
  hideCosts: boolean;
}

export function emptyTrade(): TradeDraft {
  const trade: TradeInput = {
    cardsOut: [],
    cardsIn: [{ description: "", price: "" }],
    direction: "none",
    cash: "",
    cashMethod: "show_cash",
    toReseller: false, // At a show everyone counts as a collector.
  };
  return { id: newClientId(), vendor: "", trade };
}

export function emptyDrafts(): Drafts {
  return { sale: emptyDraft(), buy: emptyBuy(), trade: emptyTrade() };
}

/** Is there something in it that would be lost? */
export function isStarted(kind: EntryKind, drafts: Drafts): boolean {
  if (kind === "sale") {
    const { cards, total, handed, buyer } = drafts.sale;
    return cards.length > 0 || [total, handed, buyer].some((text) => text.trim() !== "");
  }
  if (kind === "buy") return isTyped(drafts.buy);
  const { vendor, trade } = drafts.trade;
  const typed = [vendor, trade.cash, ...trade.cardsIn.flatMap((card) => [card.description, card.price])];
  return trade.cardsOut.length > 0 || typed.some((text) => text.trim() !== "");
}

/** A line for one that isn't in the books: what it is about, and the amount. */
export function describeEntry(
  entry: Pick<WaitingEntry, "kind" | "draft">,
  tax: TaxRule,
): {
  what: string[];
  cents: number;
  paid: string;
} {
  const { kind, draft } = entry as WaitingEntry;
  if (kind === "sale") {
    return {
      what: draft.cards.map(lineName),
      cents: checkSale(draft, tax).buyerPaysCents,
      paid: paymentName(draft.payment, SHOW_PAYMENT_LABELS),
    };
  }
  if (kind === "buy") {
    const small = draft.pileCount.trim() ? [`${draft.pileCount.trim()} low-value cards`] : [];
    const what = [...draft.cards.map((card) => card.title.trim()).filter(Boolean), ...small];
    return { what, cents: checkBuy(draft).totalCents, paid: paymentName(draft.payment, BUY_PAYMENT_LABELS) };
  }
  const { cardsIn, cardsOut, cash, direction } = draft.trade;
  const theirs = cardsIn.map((card) => card.description.trim()).filter(Boolean);
  return {
    what: [...theirs, ...cardsOut.map(({ card }) => `For our ${card.description}`)],
    cents: direction === "none" ? 0 : (parseDollarsToCents(cash) ?? 0),
    paid: { none: "no cash", we_pay: "we pay them", they_pay: "they pay us" }[direction],
  };
}

/** An unfinished one from another device, as this screen needs it. Null when it can't be read. */
export function openedHere({ kind, client_id, content }: UnfinishedEntry): Partial<Drafts> | null {
  const id = client_id;
  if (kind === "sale" && Array.isArray(content.cards)) return { sale: { ...emptyDraft(), ...content, id } };
  if (kind === "buy" && Array.isArray(content.cards)) return { buy: { ...emptyBuy(), ...content, id } };
  if (kind === "trade" && content.trade) return { trade: { ...emptyTrade(), ...content, id } };
  return null;
}

/** The ones the server doesn't have. One whose answer got lost is in the show already. */
export function stillWaiting(waiting: WaitingEntry[], show: OpenShow): WaitingEntry[] {
  return waiting.filter((entry) => !hasSaved(show, entry.draft.id));
}

/** Each show has its own place, so starting the next show can't wipe a sale that never reached the server. */
const showKey = (showId: number) => `cardlot_show_entries_${showId}`;
/** Each person's own: someone else who signs in on this device never sees or sends them, and two businesses can both have
 * a show with this number (#443). */
const storageKey = (showId: number) => ownKey(showKey(showId));
/** Where the last show was kept before each had its own place. */
const OLD_STORAGE_KEY = "cardlot_show_entries";

/** The shows this browser couldn't keep, because its storage is blocked or full (#558): what the screen has, and the ids
 * of the entries that neither the device nor the server has. Opening another page of CARDLOT doesn't lose these, and
 * the browser asks before it closes or reloads the page. */
const onlyInMemory = new Map<string, { kept: KeptEntries; onlyHere: string[] }>();

const askBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();

export interface KeepResult {
  /** The browser kept everything on this device. */
  isKept: boolean;
  /** The ids of what would be gone after a reload. */
  onlyHere: string[];
}

/** Keeps the entries on this device, and says which of them it couldn't. `onServer` are half typed ones the server has as
 * they are now. */
export function keepEntries(kept: KeptEntries, onServer: string[] = []): KeepResult {
  let result: KeepResult = { isKept: true, onlyHere: [] };
  try {
    localStorage.setItem(storageKey(kept.showId), JSON.stringify(kept));
    onlyInMemory.delete(storageKey(kept.showId));
  } catch {
    // An earlier copy can still be there, so what hasn't changed since is safe. The server's copy of a half typed one is
    // safe too, unless the device has an older one: after a reload that one would be saved over it.
    const stored = entriesIn(storedEntries(kept.showId));
    const same = new Set(stored.map((entry) => JSON.stringify(entry)));
    const older = new Set(stored.map((entry) => entry.draft.id));
    const isOnServer = ({ draft, isTyping }: (typeof stored)[number]) =>
      isTyping && onServer.includes(draft.id) && !older.has(draft.id);
    const onlyHere = entriesIn(kept)
      .filter((entry) => !same.has(JSON.stringify(entry)) && !isOnServer(entry))
      .map((entry) => entry.draft.id);
    onlyInMemory.set(storageKey(kept.showId), { kept, onlyHere });
    result = { isKept: false, onlyHere };
  }
  if ([...onlyInMemory.values()].some((each) => each.onlyHere.length > 0)) {
    window.addEventListener("beforeunload", askBeforeLeaving);
  } else window.removeEventListener("beforeunload", askBeforeLeaving);
  return result;
}

/** Everything that would be missed: what waits to be sent, and what is half typed. */
function entriesIn(kept: KeptEntries | null) {
  if (!kept) return [];
  const typed = KINDS.filter((kind) => isStarted(kind, kept.drafts));
  return [
    ...kept.waiting.map(({ kind, draft }) => ({ kind, draft, isTyping: false })),
    ...typed.map((kind) => ({ kind, draft: kept.drafts[kind], isTyping: true })),
  ];
}

export function keptEntries(showId: number): KeptEntries {
  const kept = onlyInMemory.get(storageKey(showId))?.kept ?? storedEntries(showId);
  return kept ?? { showId, drafts: emptyDrafts(), waiting: [], hideCosts: false };
}

function storedEntries(showId: number): KeptEntries | null {
  try {
    takeOldEntries(showId);
    const kept = JSON.parse(localStorage.getItem(storageKey(showId)) ?? "null") as KeptEntries | null;
    if (kept?.showId === showId && kept.drafts && Array.isArray(kept.waiting)) {
      return { ...kept, drafts: { ...emptyDrafts(), ...kept.drafts } };
    }
  } catch {
    // Storage blocked or holding junk.
  }
  return null;
}

/** From before entries were kept per person: whoever opens the show first gets them, and nobody after that. */
function takeOldEntries(showId: number) {
  const own = storageKey(showId);
  for (const old of [showKey(showId), OLD_STORAGE_KEY]) {
    const stored = localStorage.getItem(old);
    if (old === own || stored === null || localStorage.getItem(own) !== null) continue;
    if (old === OLD_STORAGE_KEY && (JSON.parse(stored) as KeptEntries | null)?.showId !== showId) continue;
    localStorage.setItem(own, stored);
    localStorage.removeItem(old);
  }
}

const DEVICE_KEY = "cardlot_device";
let blockedDeviceId = "";

/** This browser, so two people who both sell keep their own unfinished ones. */
export function thisDevice(): { device_id: string; device: string } {
  const agent = navigator.userAgent;
  const device = /iPad|Tablet|Android(?!.*Mobile)/i.test(agent) ? "tablet" : /Mobi/i.test(agent) ? "phone" : "computer";
  try {
    const kept = localStorage.getItem(DEVICE_KEY) ?? newClientId();
    localStorage.setItem(DEVICE_KEY, kept);
    return { device_id: kept, device };
  } catch {
    blockedDeviceId ||= newClientId();
    return { device_id: blockedDeviceId, device };
  }
}
