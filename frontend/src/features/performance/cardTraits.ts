/**
 * What sells best, by what is on the card: player, team, year, rookie, brand, parallel, numbering, autograph,
 * memorabilia and grade. Player, team, year and rookie come from the card's saved details when someone filled them in
 * (#100); everything else, and any detail left blank, is read from the card title, the same way Bulk add finds the
 * player (inventory/playerInTitle.ts). Pure functions, whole cents.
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
  if (run === null) return "Not numbered";
  if (run === 1) return "1 of 1";
  if (run <= 25) return "/25 or less";
  if (run <= 99) return "/26 to /99";
  if (run <= 499) return "/100 to /499";
  return "/500 and up";
}

function gradeGroup(title: string): string {
  const found = /\b(PSA|BGS|SGC|CGC|Beckett|TAG)\s*(?:GEM\s*(?:MINT|MT)\s*)?(10|\d(?:\.5)?)\b/i.exec(title);
  if (found) return `${found[1].toUpperCase() === "BECKETT" ? "BGS" : found[1].toUpperCase()} ${found[2]}`;
  return has(title, "psa|bgs|sgc|cgc|graded|slab") ? "Graded, grade not in title" : "Raw";
}

function brandOf(title: string): string {
  const brand = BRANDS.find((name) => has(title, name.replace(" ", "\\s+")));
  if (brand) return brand;
  return PANINI_SETS.some((set) => has(title, set.replace(" ", "\\s+"))) ? "Panini" : "Other or not in title";
}

function parallelOf(title: string): string {
  const found = PARALLELS.find((name) => has(title, name.replace(/[ -]/g, "[\\s-]?")));
  return found ?? "Base or not in title";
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
        : "Not a rookie";
    case "brand":
      return brandOf(title);
    case "parallel":
      return parallelOf(title);
    case "numbered":
      return numberedGroup(title);
    case "auto":
      return has(title, "auto|autos|autograph|autographed|signed|signature|rpa") ? "Autograph" : "No autograph";
    case "memorabilia":
      return has(title, "patch|relic|jersey|memorabilia|rpa|game[\\s-]used|swatch")
        ? "Patch or relic"
        : "No patch or relic";
    case "graded":
      return gradeGroup(title);
    case "price":
      return PRICE_BANDS.find((band) => sale.price_cents < band.below)?.label ?? "";
    default:
      return groupOf(sale, trait);
  }
}

/** The "nothing found" group of a trait sorts to the bottom, whatever its numbers. */
export function isUnknown(label: string): boolean {
  return Object.values(NOT_SET).includes(label) || label === "Other or not in title";
}

function sortValue(row: BreakdownRow, by: SortBy): number {
  if (by === "profit") return row.profitCents;
  if (by === "cards") return row.cards;
  if (by === "sales") return row.salesCents;
  if (by === "margin") return row.margin ?? -Infinity;
  return row.days === null ? -Infinity : -row.days;
}

/** Groups by trait, with capitals ignored (LeBron and Lebron are one player); the first spelling is the label. */
function groupByTrait(sales: Sale[], trait: Trait): Map<string, { label: string; sales: Sale[] }> {
  const groups = new Map<string, { label: string; sales: Sale[] }>();
  for (const sale of sales) {
    const label = traitOf(sale, trait);
    const key = label.toLowerCase();
    const group = groups.get(key) ?? { label, sales: [] };
    group.sales.push(sale);
    groups.set(key, group);
  }
  return groups;
}

/** One row per group of the trait, best first by `by`; the group where nothing was found goes last. */
export function byTrait(sales: Sale[], trait: Trait, by: SortBy): BreakdownRow[] {
  return [...groupByTrait(sales, trait).values()]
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
export function salesIn(sales: Sale[], trait: Trait, group: string): Sale[] {
  const found = groupByTrait(sales, trait).get(group.toLowerCase())?.sales ?? [];
  return [...found].sort((a, b) => b.sold_date.localeCompare(a.sold_date));
}
