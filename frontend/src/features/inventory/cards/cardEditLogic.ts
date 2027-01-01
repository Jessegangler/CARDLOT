/**
 * Card details editing. The card is locked until "Edit" is pressed; "Lock" saves and the changed fields flash gold.
 * Cost and status are never edited here: they move only through bookkeeping events (purchase, sale, grading...).
 * Pure functions.
 */

import { placesToSell } from "../../../lib/places";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import { GAME_ICON, GAMES, hasFact, hasSport, isSealed, playerLabel, sportLabel, type CardKind } from "./kinds";
import {
  FLAG_FIELDS,
  TEXT_FACT_FIELDS,
  contradicting,
  type CardFacts,
  type FlagFact,
  type TextFact,
} from "./cardFacts";

/** How a sold card did. Someone who may not see costs only gets the day and the price, and no price when it was split by
 * what the cards cost (#582). `net_cents` is the price after fees, or the price itself when `fees_known` is false. */
export interface CardSale {
  sold_date: string;
  price_cents: number | null;
  net_cents?: number;
  fees_known?: boolean;
  profit_before_fees_cents?: number;
  profit_cents?: number;
}

/** A card as GET /api/inventory/cards/:id sends it (`CardDetailsOut` in backend/cardlot/routes/inventory.py). */
export interface CardRecord extends CardFacts {
  id: number;
  serial: string;
  description: string;
  status: string;
  /** As on a CardRow. */
  show_to_wrap_up?: string;
  /** The buyer whose payment it waits for (#272). Empty when it isn't in a waiting sale. */
  waiting_for?: string;
  /** Left out: a sports card. */
  kind?: CardKind;
  sold_on_ebay?: boolean;
  /** New prices that didn't reach eBay, each saying eBay still has the old one (#228). */
  ebay_price_problems?: string[];
  /** As on a CardRow. */
  ebay_how?: string;
  /** As on a CardRow. They can't be changed here. */
  extra_fields?: Record<string, string>;
  /** That eBay order, while the card waits for its payout. */
  ebay_order_id?: string;
  /** Left out for someone who may not see it (#582). */
  cost_cents?: number;
  /** Paid on top of the cost for shipping, tax and fees. Null when not known. */
  purchase_fees_cents?: number | null;
  group_count: number;
  lot: string;
  purchase_date: string | null;
  listed_price_cents: number | null;
  listed_date: string | null;
  sport: string;
  assigned_to: string;
  location: string;
  times_shown: number;
  /** The card's eBay listing, kept once it is listed (#228). Empty when it has none. */
  ebay_item_id?: string;
  ebay_url?: string;
  /** eBay's own search pages for this card, for a person to look at (#265). */
  ebay_search_url?: string;
  ebay_sold_search_url?: string;
  /** The day the eBay buyer said it hasn't arrived, until that has ended. */
  not_received_on?: string | null;
  /** Null when the card is not sold, or its sale is not recorded. */
  sale: CardSale | null;
  /** The sides that have a picture. */
  photos: ("front" | "back")[];
}

export type EditableField =
  | "description"
  | "kind"
  | "sport"
  | "lot"
  | "purchase_date"
  | "listed_price"
  | "listed_date"
  | "assigned_to"
  | "location"
  | TextFact
  | FlagFact;

/** What a ticked field, such as Rookie, holds in the form. Not ticked is "". */
export const YES = "Yes";

/** The form keeps every field as typed text. */
export type CardDraft = Record<EditableField, string>;

export const FIELD_LABELS: Record<EditableField, string> = {
  description: "Card title",
  kind: "What it is",
  sport: "Sport",
  lot: "Lot / where it came from",
  purchase_date: "Purchase date",
  listed_price: "Listed price",
  listed_date: "Listed date",
  assigned_to: "Assigned to",
  location: "Location",
  ...(Object.fromEntries([...TEXT_FACT_FIELDS, ...FLAG_FIELDS].map(({ name, label }) => [name, label])) as Record<
    TextFact | FlagFact,
    string
  >),
};

/** For a card that shows more than one sport. */
export const MULTI_SPORT = "Multi-sport";

/** The sport badge on Card details: each sport and its ball (same list as the mockup). "" is no sport. */
export const SPORTS: { name: string; icon: string }[] = [
  { name: "Baseball", icon: "⚾" },
  { name: "Basketball", icon: "🏀" },
  { name: "Football", icon: "🏈" },
  { name: "Hockey", icon: "🏒" },
  { name: "Soccer", icon: "⚽" },
  { name: "Golf", icon: "⛳" },
  { name: "Tennis", icon: "🎾" },
  { name: "Boxing / MMA", icon: "🥊" },
  { name: "Wrestling", icon: "🤼" },
  { name: "Racing", icon: "🏁" },
  { name: MULTI_SPORT, icon: "🏅" },
  { name: "", icon: "❔" },
];

/** What the business changed about the list: sports it doesn't offer, and its own. */
export interface SportChoices {
  hidden: string[];
  added: string[];
}

const OWN_SPORT_ICON = "🏅";
let choices: SportChoices = { hidden: [], added: [] };

/** Called with the saved business details whenever they are loaded or saved. */
export function setSportChoices(saved: SportChoices | undefined): void {
  choices = saved ?? { hidden: [], added: [] };
}

/** The sports a pick list offers. `current`, the card's own sport, stays in the list though it is hidden. */
export function offeredSports(current = "", kind: CardKind = "sports"): { name: string; icon: string }[] {
  const games = GAMES.map((name) => ({ name, icon: GAME_ICON }));
  const own = choices.added.map((name) => ({ name, icon: OWN_SPORT_ICON }));
  if (kind === "game") return [...games, ...own, ...SPORTS.filter(({ name }) => !name)];
  const noSport = SPORTS.filter(({ name }) => !name);
  const builtIn = SPORTS.filter(({ name }) => name && (name === current || !choices.hidden.includes(name)));
  return [...builtIn, ...(isSealed(kind) ? games : []), ...own, ...noSport];
}

export function sportIcon(sport: string): string {
  if (choices.added.includes(sport)) return OWN_SPORT_ICON;
  if (GAMES.includes(sport)) return GAME_ICON;
  return SPORTS.find((each) => each.name === sport)?.icon ?? "❔";
}
/** Where a card is meant to sell, the business's own places (#493) last. "" is not assigned yet. */
export const placesToAssign = (): string[] => [
  "",
  "eBay",
  "Whatnot",
  "Card show inventory",
  ...placesToSell().map((place) => place.name),
];

/** A blank listed price means "no price" (null), not $0.00. */
function listedCents(text: string): number | null {
  return text.trim() === "" ? null : parseDollarsToCents(text);
}

function money(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

export function draftOf(card: CardRecord): CardDraft {
  return {
    description: card.description,
    kind: card.kind ?? "sports",
    sport: card.sport,
    lot: card.lot,
    purchase_date: card.purchase_date ?? "",
    listed_price: money(card.listed_price_cents),
    listed_date: card.listed_date ?? "",
    assigned_to: card.assigned_to,
    location: card.location,
    ...(Object.fromEntries([
      ...TEXT_FACT_FIELDS.map(({ name }) => [name, card[name]]),
      ...FLAG_FIELDS.map(({ name }) => [name, card[name] ? YES : ""]),
    ]) as Record<TextFact | FlagFact, string>),
  };
}

/** The fields whose value really changed (spaces and "$" ignored). */
export function changedFields(card: CardRecord, draft: CardDraft): EditableField[] {
  const before = draftOf(card);
  return (Object.keys(before) as EditableField[]).filter((field) => {
    if (field === "listed_price") {
      return listedCents(draft.listed_price) !== card.listed_price_cents;
    }
    return draft[field].trim() !== before[field].trim();
  });
}

/** The label of a box, in the words of what the card is. */
export function fieldLabel(name: EditableField, kind: CardKind): string {
  if (name === "sport") return sportLabel(kind);
  return name === "player" ? playerLabel(kind) : FIELD_LABELS[name];
}

/** Another kind of card: what it has no box for is emptied, so nothing stays on the card that nobody sees. */
export function withKind(draft: CardDraft, kind: CardKind): CardDraft {
  const gone = [...TEXT_FACT_FIELDS, ...FLAG_FIELDS].filter(({ name }) => !hasFact(kind, name));
  return {
    ...draft,
    ...Object.fromEntries(gone.map(({ name }) => [name, ""])),
    kind,
    sport: offeredSports("", kind).some(({ name }) => name === draft.sport) && hasSport(kind) ? draft.sport : "",
  };
}

export function draftProblems(draft: CardDraft): string[] {
  const problems: string[] = [];
  if (draft.description.trim() === "") problems.push("The card needs a title.");
  if (draft.listed_price.trim() !== "" && parseDollarsToCents(draft.listed_price) === null) {
    problems.push("Listed price is not a dollar amount.");
  }
  for (const field of contradicting(draft)) {
    const question = field === "print_run" ? "numbered_answer" : "graded_answer";
    problems.push(
      `"${FIELD_LABELS[question]}" says ${draft[question]}, but "${FIELD_LABELS[field]}" is filled in. Change one of them.`,
    );
  }
  for (const field of ["purchase_date", "listed_date"] as const) {
    if (draft[field] !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(draft[field])) {
      problems.push(`${FIELD_LABELS[field]} is not a date.`);
    }
  }
  return problems;
}

/** The body of PUT /api/inventory/cards/:id. */
export type CardChanges = Record<string, string | number | boolean | null>;

/** Only the changed fields, in the server's names and units. */
export function updateBody(card: CardRecord, draft: CardDraft): CardChanges {
  const body: CardChanges = {};
  for (const field of changedFields(card, draft)) {
    if (field === "listed_price") body.listed_price_cents = listedCents(draft.listed_price);
    else if (field === "purchase_date" || field === "listed_date") body[field] = draft[field] || null;
    else if (FLAG_FIELDS.some(({ name }) => name === field)) body[field] = draft[field] === YES;
    else body[field] = draft[field].trim();
  }
  return body;
}
