/** Editing many cards at once (#147): picking rows, and turning the edit bar into the changes the server takes
 * (PATCH /api/inventory/cards/bulk). Only filled-in fields change; cost, purchase date and serial never do, and the
 * status only moves between Hold and Listed. Pure functions. */

import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import {
  FLAG_FIELDS,
  GRADING_FIELDS,
  TEXT_FACT_FIELDS,
  contradicting,
  type FlagFact,
  type TextFact,
} from "./cardFacts";
import type { CardRow, FilterChoices } from "./cardsApi";
import { wrongSport, type TeamsBySport } from "./teams";

/** What the server takes. A price is either set or moved by a percentage, not both. */
export interface BulkChanges extends Partial<Record<BulkText, string> & Record<FlagFact, boolean>> {
  listed_price_cents?: number;
  price_change_percent?: number;
  listed_date?: string;
  location?: string;
  assigned_to?: string;
  lot?: string;
  sport?: string;
  status?: "hold" | "listed";
}

/** What is on the card that many cards can share. The print run and cert number differ on every card. */
type BulkText = Exclude<TextFact, "print_run" | "cert_number" | "notes">;
/** Picked to make an answer unknown again (#483). The server keeps that as a blank. Not the same as leaving it. */
export const UNKNOWN = "Unknown";
const ANSWERS = ["", "Yes", "No", UNKNOWN];
export const BULK_TEXTS: { name: BulkText; label: string; suggest?: keyof FilterChoices; choices?: string[] }[] = [
  { name: "team", label: "Team", suggest: "teams" },
  { name: "player", label: "Player", suggest: "players" },
  { name: "year", label: "Year", suggest: "years" },
  { name: "manufacturer", label: "Brand", suggest: "manufacturers" },
  { name: "set_name", label: "Set", suggest: "set_names" },
  { name: "insert_name", label: "Insert", suggest: "insert_names" },
  { name: "variation", label: "Parallel", suggest: "variations" },
  { name: "card_number", label: "Card number" },
  { name: "numbered_answer", label: "Serial numbered?", choices: ANSWERS },
  ...GRADING_FIELDS.flatMap(({ name, label, choices }) =>
    name === "graded_answer" || name === "grader" || name === "grade" || name === "condition"
      ? [{ name, label, choices: name === "graded_answer" ? ANSWERS : choices }]
      : [],
  ),
];
const LABELS = new Map(TEXT_FACT_FIELDS.map(({ name, label }) => [name, label]));
const LONGEST = new Map(TEXT_FACT_FIELDS.map(({ name, maxLength }) => [name, maxLength]));

/** The edit bar as typed. Empty means "leave it". */
export interface BulkForm {
  price: string;
  priceMode: "set" | "percent";
  listedDate: string;
  location: string;
  assignedTo: string;
  lot: string;
  sport: string;
  status: "" | "hold" | "listed";
  texts: Partial<Record<BulkText, string>>;
  flags: Partial<Record<FlagFact, "" | "yes" | "no">>;
}

export const EMPTY_FORM: BulkForm = {
  price: "",
  priceMode: "set",
  listedDate: "",
  location: "",
  assignedTo: "",
  lot: "",
  sport: "",
  status: "",
  texts: {},
  flags: {},
};

/** The ids from one row to another, either way round, in the order shown. Shift-click and Shift+arrows. */
export function idsBetween(rows: CardRow[], fromId: number, toId: number): number[] {
  const from = rows.findIndex((card) => card.id === fromId);
  const to = rows.findIndex((card) => card.id === toId);
  if (from < 0 || to < 0) return [toId];
  const [low, high] = from < to ? [from, to] : [to, from];
  return rows.slice(low, high + 1).map((card) => card.id);
}

export function toggled(selected: Set<number>, id: number): Set<number> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

const isAnswer = (name: BulkText) => name === "graded_answer" || name === "numbered_answer";

/** The changes, or a plain reason they can't be sent yet. */
export function changesFrom(form: BulkForm): { changes: BulkChanges } | { problem: string } {
  const changes: BulkChanges = {};
  const price = form.price.trim();
  if (price) {
    if (form.priceMode === "set") {
      const cents = parseDollarsToCents(price);
      if (cents === null || cents < 0) return { problem: "Type the new price in dollars, like 24.99." };
      changes.listed_price_cents = cents;
    } else {
      const percent = Number(price.replace("%", ""));
      if (!Number.isFinite(percent) || percent === 0 || percent < -90 || percent > 500) {
        return { problem: "Type how much to move the price, from -90% to +500%, like -10." };
      }
      changes.price_change_percent = percent;
    }
  }
  if (form.listedDate) changes.listed_date = form.listedDate;
  if (form.location.trim()) changes.location = form.location.trim();
  if (form.assignedTo.trim()) changes.assigned_to = form.assignedTo.trim();
  if (form.lot.trim()) changes.lot = form.lot.trim();
  if (form.sport.trim()) changes.sport = form.sport.trim();
  if (form.status) {
    // Sold, At grader and Lost book something, so they have their own screens; the server refuses them too.
    if (form.status !== "hold" && form.status !== "listed") {
      return { problem: "Here a card can only go to Hold or Listed." };
    }
    changes.status = form.status;
  }
  for (const { name, label } of BULK_TEXTS) {
    const text = form.texts[name]?.trim();
    if (!text) continue;
    if (text === UNKNOWN && isAnswer(name)) {
      changes[name] = "";
      continue;
    }
    const longest = LONGEST.get(name) ?? Infinity;
    if (text.length > longest) return { problem: `${label} can have ${longest} letters at most.` };
    changes[name] = text;
  }
  for (const { name } of FLAG_FIELDS) if (form.flags[name]) changes[name] = form.flags[name] === "yes";
  if (Object.keys(changes).length === 0) return { problem: "Fill in at least one thing to change." };
  return { changes };
}

const yesNo = (ticked: boolean | undefined) => (ticked ? "yes" : "no");
/** A label inside a sentence: "Card number" is "card number". */
const inText = (label: string) => label[0].toLowerCase() + label.slice(1);
const STATUS_WORDS = { hold: "Hold", listed: "Listed" };

/** "location to Box 3, price down 10%". */
export function describe(changes: BulkChanges): string {
  const parts: string[] = [];
  if (changes.listed_price_cents !== undefined) parts.push(`price to ${formatCents(changes.listed_price_cents)}`);
  if (changes.price_change_percent !== undefined) {
    const percent = changes.price_change_percent;
    parts.push(`price ${percent < 0 ? "down" : "up"} ${Math.abs(percent)}%`);
  }
  if (changes.listed_date) parts.push(`listed date to ${changes.listed_date}`);
  if (changes.location) parts.push(`location to ${changes.location}`);
  if (changes.assigned_to) parts.push(`assigned to ${changes.assigned_to}`);
  if (changes.lot) parts.push(`lot to ${changes.lot}`);
  if (changes.sport) parts.push(`sport to ${changes.sport}`);
  if (changes.status) parts.push(`status to ${STATUS_WORDS[changes.status]}`);
  for (const { name, label } of BULK_TEXTS) {
    if (changes[name] !== undefined) parts.push(`${inText(label)} to ${changes[name] || UNKNOWN}`);
  }
  for (const { name, label } of FLAG_FIELDS) {
    if (changes[name] !== undefined) parts.push(`${inText(label)} to ${yesNo(changes[name])}`);
  }
  return parts.join(", ");
}

/** Old and new, for the check before saving: "Box 1 → Box 3", "$20.00 → $18.00". */
export function preview(card: CardRow, changes: BulkChanges): string[] {
  const shown = (value: string | null | undefined) => value || "(blank)";
  const money = (cents: number | null) => (cents === null ? "(no price)" : formatCents(cents));
  const lines: string[] = [];
  if (changes.listed_price_cents !== undefined) {
    lines.push(`price ${money(card.listed_price_cents)} → ${formatCents(changes.listed_price_cents)}`);
  }
  if (changes.price_change_percent !== undefined) {
    const old = card.listed_price_cents;
    const moved = old === null ? null : Math.round((old * (100 + changes.price_change_percent)) / 100);
    lines.push(`price ${money(old)} → ${money(moved)}`);
  }
  if (changes.listed_date) lines.push(`listed ${shown(card.listed_date)} → ${changes.listed_date}`);
  if (changes.location) lines.push(`location ${shown(card.location)} → ${changes.location}`);
  if (changes.assigned_to) lines.push(`assigned ${shown(card.assigned_to)} → ${changes.assigned_to}`);
  if (changes.lot) lines.push(`lot ${shown(card.lot)} → ${changes.lot}`);
  if (changes.sport) lines.push(`sport ${shown(card.sport)} → ${changes.sport}`);
  if (changes.status) lines.push(`status ${card.status} → ${changes.status}`);
  for (const { name, label } of BULK_TEXTS) {
    if (changes[name] !== undefined) {
      lines.push(`${inText(label)} ${shown(card[name])} → ${changes[name] || UNKNOWN}`);
    }
  }
  for (const { name, label } of FLAG_FIELDS) {
    if (changes[name] !== undefined) lines.push(`${inText(label)} ${yesNo(card[name])} → ${yesNo(changes[name])}`);
  }
  return lines;
}

/** "team on 3 cards": what someone filled in before that this would write over with something else. */
export function writtenOver(cards: CardRow[], changes: BulkChanges): string[] {
  const texts = [{ name: "sport" as const, label: "Sport" }, ...BULK_TEXTS];
  return texts.flatMap(({ name, label }) => {
    const count = cards.filter(
      (card) => changes[name] !== undefined && card[name] && card[name] !== changes[name],
    ).length;
    return count ? [`${inText(label)} on ${count} card${count === 1 ? "" : "s"}`] : [];
  });
}

/** A card that would say it isn't graded or numbered and still have those details, or the other way round (#483), or
 * that would have another sport's team (#484). */
export interface Conflict {
  id: number;
  serial: string;
  /** The contradicting details as the card has them, by field. */
  held: Record<string, string>;
  /** What contradicts the answer: 'Numbered 12/99'. */
  details: string;
  /** The new answer rules out what the card has already, so clearing that settles it. */
  canClear: boolean;
}

export function conflicts(cards: CardRow[], changes: BulkChanges, teams: TeamsBySport | null = null): Conflict[] {
  return cards.flatMap((card) => {
    const after = { ...card, ...changes };
    const fields: TextFact[] = contradicting(after);
    // Only for a new sport: an old pair that doesn't fit never stops an unrelated change.
    if (changes.sport && wrongSport(teams, changes.sport, after.team ?? "")) fields.push("team");
    if (!fields.length) return [];
    const details = fields.map((field) => `${LABELS.get(field)} ${after[field]}`).join(", ");
    const held = Object.fromEntries(fields.map((field) => [field, after[field] ?? ""]));
    return [
      { id: card.id, serial: card.serial, held, details, canClear: fields.every((field) => !(field in changes)) },
    ];
  });
}

const CONFLICTS_NAMED = 5;

/** "CL-000005 (Numbered 12/99) and 3 more". */
export function named(found: Conflict[]): string {
  const some = found.slice(0, CONFLICTS_NAMED).map(({ serial, details }) => `${serial} (${details})`);
  const more = found.length - some.length;
  return `${some.join(", ")}${more ? ` and ${more} more` : ""}`;
}

/** Cards the server will refuse, so the check can name them before anything is sent. */
export function refused(cards: CardRow[], changes: BulkChanges): CardRow[] {
  return cards.filter(
    (card) =>
      (changes.status !== undefined && card.status !== "hold" && card.status !== "listed") ||
      (changes.price_change_percent !== undefined && card.listed_price_cents === null),
  );
}

/** Keys only work when no box has the cursor. */
export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || !element.tagName) return false;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName) || element.isContentEditable;
}

export const KEYS: [string, string][] = [
  ["↑ ↓", "Move between cards"],
  ["Space", "Select or unselect the card"],
  ["Shift + ↑ ↓", "Select a range"],
  ["Ctrl + A", "Select every card that matches"],
  ["E", "Change the selected cards"],
  ["Enter", "Check, then save"],
  ["Esc", "Cancel"],
  ["?", "Show these keys"],
];
