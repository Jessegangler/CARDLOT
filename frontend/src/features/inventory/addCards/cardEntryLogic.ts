/**
 * One card being typed or scanned into an add-inventory form (New purchase and Bulk add). Pure functions.
 *
 * Required: a title, the player, the sport and the price (blueprint page 7, "Basics"). A group of similar cards needs
 * no player. Everything else is asked for but may stay blank.
 */

import {
  BLANK_FACTS,
  FLAG_FIELDS,
  TEXT_FACT_FIELDS,
  contradicting,
  titleFromFacts,
  type CardFacts,
  type FlagFact,
  type TextFact,
} from "../cards/cardFacts";
import { offeredSports } from "../cards/cardEditLogic";
import { hasFact, hasSport, isSealed, playerLabel, sportLabel, usualKind, type CardKind } from "../cards/kinds";
import { playerAfterTitleChange } from "../playerInTitle";
import { parseCount, parseDollarsToCents, type PurchaseCardInput } from "../purchase/purchaseLogic";

export const LONGEST_TITLE = 255;

/** What the server read from a scan (`CardReading` in backend/cardlot/card_reader.py). */
export type CardReading = Omit<CardFacts, "condition" | "notes" | "language"> & { sport: string; unsure: string[] };

/** "kept": the picture is on the card, but nothing read it, so a person fills in the boxes. */
export type ScanState = "none" | "reading" | "read" | "kept" | "failed";

/** What a card picture may be. The server turns iPhone photos (HEIC) into JPEGs. */
export const PICTURE_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

export interface CardEntry {
  id: string;
  /** "" uses the title written from the facts. */
  title: string;
  price: string;
  /** How many cheap similar cards this row holds. "" is one card. */
  count: string;
  kind: CardKind;
  sport: string;
  assignedTo: string;
  location: string;
  listedPrice: string;
  listedDate: string;
  facts: CardFacts;
  front: File | null;
  back: File | null;
  scan: ScanState;
  scanError: string;
  /** What the last scan said, so a new scan replaces that and leaves what a person typed. */
  reading: CardReading | null;
  /** Fields the scan was not sure about and nobody has touched since. */
  unsure: string[];
  /** The sport changed under a team: someone has to pick another, clear it or keep it before saving (#484). */
  teamToCheck: boolean;
}

/** What a whole batch has in common. New cards start with it. */
/** `kind` "" is what the business usually sells. */
export type SharedFields = Pick<CardEntry, "sport" | "assignedTo" | "location"> & { kind?: CardKind | "" };
export const NOTHING_SHARED: SharedFields = { kind: "", sport: "", assignedTo: "", location: "" };

let entriesMade = 0;

export function newEntry(shared: SharedFields = NOTHING_SHARED): CardEntry {
  entriesMade += 1;
  return {
    id: `card-${entriesMade}`,
    title: "",
    price: "",
    count: "",
    ...shared,
    kind: shared.kind || usualKind(),
    listedPrice: "",
    listedDate: "",
    facts: BLANK_FACTS,
    front: null,
    back: null,
    scan: "none",
    scanError: "",
    reading: null,
    unsure: [],
    teamToCheck: false,
  };
}

export function entryTitle(entry: CardEntry): string {
  return entry.title.trim() || titleFromFacts(entry.facts).slice(0, LONGEST_TITLE);
}

/** The player follows the title until someone types a name. */
export function changeTitle(entry: CardEntry, title: string): CardEntry {
  if (entry.kind !== "sports") return { ...entry, title }; // the title is read as a sports card's
  const player = playerAfterTitleChange({ title: entry.title, player: entry.facts.player }, title);
  return { ...entry, title, facts: { ...entry.facts, player } };
}

export function changeFact(entry: CardEntry, name: TextFact | FlagFact, value: string | boolean): CardEntry {
  const teamToCheck = name === "team" ? false : entry.teamToCheck;
  return { ...entry, facts: { ...entry.facts, [name]: value }, unsure: without(entry.unsure, name), teamToCheck };
}

export function changeSport(entry: CardEntry, sport: string): CardEntry {
  const teamToCheck = entry.teamToCheck || (sport !== entry.sport && entry.facts.team !== "");
  return { ...entry, sport, unsure: without(entry.unsure, "sport"), teamToCheck };
}

/** Another kind of card: what it has no box for is emptied, so nothing is saved that nobody sees. */
export function changeKind(entry: CardEntry, kind: CardKind): CardEntry {
  const facts = Object.fromEntries(
    Object.entries(entry.facts).map(([name, value]) => [
      name,
      hasFact(kind, name as TextFact | FlagFact) ? value : BLANK_FACTS[name as TextFact | FlagFact],
    ]),
  ) as CardFacts;
  const fits = hasSport(kind) && offeredSports("", kind).some(({ name }) => name === entry.sport);
  const unsure = entry.unsure.filter((name) => name === "sport" || hasFact(kind, name as TextFact | FlagFact));
  return { ...entry, kind, facts, sport: fits ? entry.sport : "", unsure, teamToCheck: false };
}

export function keepTeam(entry: CardEntry): CardEntry {
  return { ...entry, teamToCheck: false };
}

function without(names: string[], name: string): string[] {
  return names.filter((each) => each !== name);
}

/** A row for several cheap similar cards, which may show different players. */
export function isCardGroup(entry: CardEntry): boolean {
  return (parseCount(entry.count) ?? 1) > 1;
}

/** What is in the way of saving this card, in a few words each. Empty when it is ready. */
export function entryProblems(entry: CardEntry): string[] {
  const problems: string[] = [];
  const count = parseCount(entry.count);
  if (!entryTitle(entry)) problems.push("title");
  const isOneCard = !isCardGroup(entry) && !isSealed(entry.kind) && entry.kind !== "other";
  if (isOneCard && !entry.facts.player.trim()) problems.push(playerLabel(entry.kind).toLowerCase());
  if (hasSport(entry.kind) && !entry.sport) problems.push(sportLabel(entry.kind).toLowerCase());
  if (entry.teamToCheck) problems.push("team checked for the new sport");
  if (!parseDollarsToCents(entry.price)) problems.push("price");
  if (count === null) problems.push("how many (a whole number)");
  if (parseDollarsToCents(entry.listedPrice) === null) problems.push("listed price (a dollar amount)");
  for (const { name, label } of TEXT_FACT_FIELDS) {
    if (contradicting(entry.facts).includes(name)) problems.push(`"${label}" cleared, or another answer`);
  }
  return problems;
}

/** Nothing typed, picked or scanned yet, so a scan can go here instead of on a new card. */
export function isUntouched(entry: CardEntry): boolean {
  const typed = [entry.title, entry.price, entry.count, entry.listedPrice, entry.listedDate];
  const facts = Object.values(entry.facts);
  return !entry.front && !entry.back && !typed.some((text) => text.trim()) && !facts.some(Boolean);
}

export interface CardPictures {
  front: File;
  back: File | null;
}

/** The order they were taken in: phones and scanners number their pictures. */
export function inPictureOrder(files: File[]): File[] {
  return [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Two-sided scans arrive front, back, front, back. An odd one out is a front whose back is missing or still coming. */
export function pairSides(files: File[], twoSided: boolean): CardPictures[] {
  if (!twoSided) return files.map((front) => ({ front, back: null }));
  const cards: CardPictures[] = [];
  for (let i = 0; i < files.length; i += 2) cards.push({ front: files[i], back: files[i + 1] ?? null });
  return cards;
}

/** Puts each scanned card on the first untouched row, or on a new one. `placed` says which row got which pictures. */
export function placeScans(
  entries: CardEntry[],
  scans: CardPictures[],
  shared?: SharedFields,
): { entries: CardEntry[]; placed: { id: string; pictures: CardPictures }[] } {
  const next = [...entries];
  const placed = scans.map((pictures) => {
    let index = next.findIndex(isUntouched);
    if (index < 0) index = next.push(newEntry(shared)) - 1;
    next[index] = startReading(next[index], pictures);
    return { id: next[index].id, pictures };
  });
  return { entries: next, placed };
}

export function startReading(entry: CardEntry, pictures: CardPictures): CardEntry {
  return { ...entry, ...pictures, scan: "reading", scanError: "" };
}

export function readingFailed(entry: CardEntry, pictures: CardPictures, scanError: string): CardEntry {
  return isLatestScan(entry, pictures) ? { ...entry, scan: "failed", scanError } : entry;
}

/** Fills in what the scan shows, or nothing when no card reader is connected (`reading` is null). A field a person typed in is never replaced. */
export function applyReading(entry: CardEntry, pictures: CardPictures, reading: CardReading | null): CardEntry {
  if (!isLatestScan(entry, pictures)) return entry;
  if (!reading) return { ...entry, scan: "kept" };
  const last = entry.reading;
  const facts = { ...entry.facts };
  const filled: string[] = [];
  for (const { name, maxLength } of TEXT_FACT_FIELDS) {
    // A scan doesn't say these.
    if (name === "language" || !hasFact(entry.kind, name)) continue;
    if (name === "condition" || name === "notes" || name === "graded_answer" || name === "numbered_answer") continue;
    if (facts[name] !== "" && facts[name] !== last?.[name]) continue;
    facts[name] = reading[name].slice(0, maxLength);
    filled.push(name);
  }
  for (const { name } of FLAG_FIELDS) {
    if (!hasFact(entry.kind, name) || facts[name] !== (last?.[name] ?? false)) continue;
    facts[name] = reading[name];
    filled.push(name);
  }
  let { sport } = entry;
  // The reader only knows sports.
  if (entry.kind === "sports" && (sport === "" || sport === last?.sport)) {
    sport = reading.sport;
    filled.push("sport");
  }
  const unsure = reading.unsure.filter((name) => filled.includes(name));
  // A team from the scan goes with the sport it read. One that was typed goes with the sport that was there.
  const sportMoved = filled.includes("team")
    ? reading.sport !== "" && sport !== reading.sport
    : entry.teamToCheck || sport !== entry.sport;
  return { ...entry, facts, sport, unsure, reading, scan: "read", teamToCheck: facts.team !== "" && sportMoved };
}

/** A slow answer about a picture that has been replaced since is out of date. */
function isLatestScan(entry: CardEntry, pictures: CardPictures): boolean {
  return entry.front === pictures.front && entry.back === pictures.back;
}

/** The card as the purchase request sends it. */
export function purchaseCard(entry: CardEntry): PurchaseCardInput {
  return {
    description: entryTitle(entry),
    price: entry.price,
    count: entry.count,
    sport: entry.sport,
    assignedTo: entry.assignedTo,
    details: {
      ...entry.facts,
      kind: entry.kind,
      location: entry.location,
      listed_price_cents: entry.listedPrice.trim() ? parseDollarsToCents(entry.listedPrice) : null,
      listed_date: entry.listedDate || null,
    },
  };
}
