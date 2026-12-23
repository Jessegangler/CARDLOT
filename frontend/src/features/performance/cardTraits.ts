/**
 * What sells best, by what is on the card: player, team, year, rookie, brand, parallel, numbering, autograph,
 * memorabilia and grade. Player, team, year and rookie come from the card's saved details when someone filled them in
 * (#100); everything else, and any detail left blank, is read from the card title, the same way Bulk add finds the
 * player (inventory/playerInTitle.ts). Several traits can be combined, such as rookie + numbered + autograph. Pure
 * functions, whole cents.
 */

import { playerInTitle, teamInTitle } from "../inventory/playerInTitle";
import { breakdownRow, type BreakdownRow } from "./breakdownLogic";
import type { Sale } from "./performanceApi";
import { groupOf } from "./salesLogic";

export type Trait =
  | "player"
  | "team"
  | "sport"
  | "year"
  | "rookie"
  | "brand"
  | "parallel"
  | "numbered"
  | "auto"
  | "memorabilia"
  | "graded"
  | "price"
  | "channel"
  | "lot";

export const TRAITS: { key: Trait; label: string }[] = [
  { key: "player", label: "Player" },
  { key: "team", label: "Team" },
  { key: "sport", label: "Sport" },
  { key: "year", label: "Year" },
  { key: "rookie", label: "Rookie" },
  { key: "brand", label: "Brand" },
  { key: "parallel", label: "Parallel" },
  { key: "numbered", label: "Numbered" },
  { key: "auto", label: "Autograph" },
  { key: "memorabilia", label: "Patch or relic" },
  { key: "graded", label: "Graded" },
  { key: "price", label: "Price" },
  { key: "channel", label: "Channel" },
  { key: "lot", label: "Lot" },
];

export type SortBy = "profit" | "cards" | "sales" | "margin" | "days";

export const SORTS: { key: SortBy; label: string }[] = [
  { key: "profit", label: "Most profit" },
  { key: "cards", label: "Most sold" },
  { key: "sales", label: "Most sales" },
  { key: "margin", label: "Best margin" },
  { key: "days", label: "Sells fastest" },
];

/** Longest first, so "Upper Deck" wins over "Deck" and "Bowman Chrome" is Bowman, not Chrome. */
const BRANDS = ["Upper Deck", "Topps", "Panini", "Bowman", "Donruss", "Leaf", "Fleer", "Score", "Skybox", "Pacific"];
/** Panini sets that name the card without "Panini" in the title. */
const PANINI_SETS = ["Prizm", "Optic", "Select", "Mosaic", "Contenders", "National Treasures", "Hoops", "Spectra"];

/** First match wins: the more particular finishes before the plain colours. */
const PARALLELS = [
  "Superfractor",
  "Printing Plate",
  "Black Finite",
  "Gold Vinyl",
  "Oil Spill",
  "Cracked Ice",
  "Tiger Stripe",
  "Atomic",
  "Mojo",
  "Shimmer",
  "Wave",
  "Lava",
  "Sapphire",
  "X-Fractor",
  "Xfractor",
  "Refractor",
  "Holo",
  "Silver",
  "Gold",
  "Orange",
  "Red",
  "Green",
  "Blue",
  "Purple",
  "Pink",
  "Black",
  "Aqua",
  "Teal",
  "Yellow",
  "Bronze",
];

/** The group of cards that don't have the thing. A combination leaves these words out, to stay short. */
const WITHOUT = {
  rookie: "Not a rookie",
  parallel: "Base or not in title",
  numbered: "Not numbered",
  auto: "No autograph",
  memorabilia: "No patch or relic",
  graded: "Raw",
} satisfies Partial<Record<Trait, string>>;

const LABEL_SEPARATOR = " · ";

const NOT_SET = { player: "No player found", team: "No team in title", year: "No year in title" };

function has(title: string, words: string): boolean {
  return new RegExp(`(?<![\\p{L}\\d])(?:${words})(?![\\p{L}\\d])`, "iu").test(title);
}

/** "2024-25" stays a season; a year straight after a slash is a print run (/2025), not a year. */
export function yearInTitle(title: string): string {
  const found = /(?<![\d/#])((?:19|20)\d{2})(?:[-/](\d{2}))?(?!\d)/.exec(title);
  if (!found) return "";
  return found[2] && Number(found[2]) === (Number(found[1]) + 1) % 100 ? `${found[1]}-${found[2]}` : found[1];
}

/** The print run: "/99" → 99, "1/1" → 1. A year-looking run right after a slash still counts (/2025). */
export function printRun(title: string): number | null {
  if (has(title, "1\\s*/\\s*1|1 of 1|one of one")) return 1;
  const found = /(?:^|[\s#(])(?:\d+\s*)?\/\s*(\d{1,4})(?!\d)/.exec(title);
  return found ? Number(found[1]) : null;
}

function numberedGroup(title: string): string {
  const run = printRun(title);
  if (run === null) return WITHOUT.numbered;
  if (run === 1) return "1 of 1";
  if (run <= 25) return "/25 or less";
  if (run <= 99) return "/26 to /99";
  if (run <= 499) return "/100 to /499";
  return "/500 and up";
}

function gradeGroup(title: string): string {
  const found = /\b(PSA|BGS|SGC|CGC|Beckett|TAG)\s*(?:GEM\s*(?:MINT|MT)\s*)?(10|\d(?:\.5)?)\b/i.exec(title);
  if (found) return `${found[1].toUpperCase() === "BECKETT" ? "BGS" : found[1].toUpperCase()} ${found[2]}`;
  return has(title, "psa|bgs|sgc|cgc|graded|slab") ? "Graded, grade not in title" : WITHOUT.graded;
}

function brandOf(title: string): string {
  const brand = BRANDS.find((name) => has(title, name.replace(" ", "\\s+")));
  if (brand) return brand;
  return PANINI_SETS.some((set) => has(title, set.replace(" ", "\\s+"))) ? "Panini" : "Other or not in title";
}

function parallelOf(title: string): string {
  const found = PARALLELS.find((name) => has(title, name.replace(/[ -]/g, "[\\s-]?")));
  return found ?? WITHOUT.parallel;
}

const PRICE_BANDS = [
  { label: "Under $5", below: 500 },
  { label: "$5 to $20", below: 2000 },
  { label: "$20 to $70", below: 7000 },
  { label: "$70 and up", below: Infinity },
];

/** The group a sold card falls in for one trait, in the words the screen uses. */
export function traitOf(sale: Sale, trait: Trait): string {
  const title = sale.description;
  switch (trait) {
    case "player":
      return sale.player?.trim() || playerInTitle(title).replace(/\.{2,}$/, "") || NOT_SET.player;
    case "team":
      return sale.team?.trim() || teamInTitle(title) || NOT_SET.team;
    case "year":
      return sale.year?.trim() || yearInTitle(title) || NOT_SET.year;
    case "rookie":
      return sale.rookie || has(title, "rc|rookie|rookies|rated rookie|1st bowman|first bowman")
        ? "Rookie"
        : WITHOUT.rookie;
    case "brand":
      return brandOf(title);
    case "parallel":
      return parallelOf(title);
    case "numbered":
      return numberedGroup(title);
    case "auto":
      return has(title, "auto|autos|autograph|autographed|signed|signature|rpa") ? "Autograph" : WITHOUT.auto;
    case "memorabilia":
      return has(title, "patch|relic|jersey|memorabilia|rpa|game[\\s-]used|swatch")
        ? "Patch or relic"
        : WITHOUT.memorabilia;
    case "graded":
      return gradeGroup(title);
    case "price":
      return PRICE_BANDS.find((band) => sale.price_cents < band.below)?.label ?? "";
    default:
      return groupOf(sale, trait);
  }
}

function isWithout(trait: Trait, label: string): boolean {
  return trait in WITHOUT && WITHOUT[trait as keyof typeof WITHOUT] === label;
}

/**
 * The group a sold card falls in for the picked traits together: "Rookie · /26 to /99 · Autograph". What the card
 * doesn't have is left out, unless it has none of it: then every "not" is spelled out, so the row still has a name.
 */
export function combinationOf(sale: Sale, traits: Trait[]): string {
  const groups = traits.map((trait) => ({ trait, label: traitOf(sale, trait) }));
  const present = groups.filter(({ trait, label }) => !isWithout(trait, label));
  return (present.length ? present : groups).map(({ label }) => label).join(LABEL_SEPARATOR);
}

/** A group where a trait was not found sorts to the bottom, whatever its numbers. */
export function isUnknown(label: string): boolean {
  const notFound = [...Object.values(NOT_SET), "Other or not in title"];
  return label.split(LABEL_SEPARATOR).some((part) => notFound.includes(part));
}

function sortValue(row: BreakdownRow, by: SortBy): number {
  if (by === "profit") return row.profitCents;
  if (by === "cards") return row.cards;
  if (by === "sales") return row.salesCents;
  if (by === "margin") return row.margin ?? -Infinity;
  return row.days === null ? -Infinity : -row.days;
}

/** Groups by the traits together. Capitals are ignored (LeBron and Lebron are one player); the first spelling shows. */
function groupByTraits(sales: Sale[], traits: Trait[]): Map<string, { label: string; sales: Sale[] }> {
  const groups = new Map<string, { label: string; sales: Sale[] }>();
  for (const sale of sales) {
    const label = combinationOf(sale, traits);
    const key = label.toLowerCase();
    const group = groups.get(key) ?? { label, sales: [] };
    group.sales.push(sale);
    groups.set(key, group);
  }
  return groups;
}

/** One row per combination of the traits, best first by `by`; groups where one was not found go last. */
export function byTraits(sales: Sale[], traits: Trait[], by: SortBy): BreakdownRow[] {
  return [...groupByTraits(sales, traits).values()]
    .map((group) => breakdownRow(group.label, group.sales))
    .sort(
      (a, b) =>
        Number(isUnknown(a.label)) - Number(isUnknown(b.label)) ||
        sortValue(b, by) - sortValue(a, by) ||
        b.cards - a.cards ||
        a.label.localeCompare(b.label),
    );
}

/** The cards sold in one group, newest sale first, for the list under a clicked row. */
export function salesIn(sales: Sale[], traits: Trait[], group: string): Sale[] {
  const found = groupByTraits(sales, traits).get(group.toLowerCase())?.sales ?? [];
  return [...found].sort((a, b) => b.sold_date.localeCompare(a.sold_date));
}
