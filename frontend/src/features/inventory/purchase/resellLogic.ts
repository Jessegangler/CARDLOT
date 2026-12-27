/**
 * What "Save and resell" on New purchase still needs before a card can go on eBay. Pure functions.
 * The rules are the server's (`what_is_missing` in backend/cardlot/services/ebay_listing.py and `saved_grade` in
 * card_details.py), which checks again before anything is listed. Whether eBay is connected is not asked here: the
 * seller assistant says so.
 */

import { entryTitle, isCardGroup, type CardEntry } from "../addCards/cardEntryLogic";
import type { TextFact } from "../cards/cardFacts";
import { hasSport, isSealed, sportLabel } from "../cards/kinds";
import { LOWEST_EBAY_PRICE_CENTS, MOST_CARDS_PER_CHECK, isGraded } from "../saboSeller/saboSellerLogic";
import { parseDollarsToCents } from "./purchaseLogic";

/** The box for each detail eBay can require. */
const BOX_OF_DETAIL: Record<string, { fact: TextFact; label: string }> = {
  Team: { fact: "team", label: "team" },
  "Year Manufactured": { fact: "year", label: "year" },
  Manufacturer: { fact: "manufacturer", label: "manufacturer" },
  Set: { fact: "set_name", label: "set" },
  "Card Number": { fact: "card_number", label: "card number" },
  "Insert Set": { fact: "insert_name", label: "insert name" },
  "Parallel/Variety": { fact: "variation", label: "variation / parallel" },
};
/** Details that are tick boxes, or read from the grade: an empty one means "no". */
const NEVER_MISSING = ["Graded", "Autographed", "Features"];
const SPORTS_EBAY_HAS_NO_NAME_FOR = ["Boxing / MMA", "Multi-sport"];
const GRADERS_ON_EBAY = ["PSA", "Beckett", "SGC", "CGC"];
const GRADE_ON_EBAY = /^(10|[1-9](\.5)?)(\.0)?$/;
/** The conditions on the form that match one of eBay's words. "Good" has none. */
const CONDITIONS_ON_EBAY = ["Gem Mint", "Mint", "Near Mint", "Excellent", "Poor / damaged"];

/** One line per card that isn't ready, such as "Card 2: front picture, listed price". Empty when all can be listed. */
export function resellProblems(entries: CardEntry[], requiredByEbay: string[]): string[] {
  if (entries.length === 0) return ["Add a card."];
  if (entries.length > MOST_CARDS_PER_CHECK) return [`No more than ${MOST_CARDS_PER_CHECK} cards at a time.`];
  return entries.flatMap((entry, index) => {
    const missing = cardProblems(entry, requiredByEbay);
    return missing.length ? [`Card ${index + 1}: ${missing.join(", ")}`] : [];
  });
}

function cardProblems(entry: CardEntry, requiredByEbay: string[]): string[] {
  if (isCardGroup(entry)) return ["one card per row, not a group"];
  const problems: string[] = [];
  if (!entryTitle(entry)) problems.push("title");
  // A game card's character may stay empty, as on the form.
  if (entry.kind === "sports" && !entry.facts.player.trim()) problems.push("player");
  if (hasSport(entry.kind) && !entry.sport) problems.push(sportLabel(entry.kind).toLowerCase());
  if (!entry.front) problems.push("front picture");
  if (!isSealed(entry.kind)) problems.push(...gradingProblems(entry));
  // eBay's list is the one for sports cards. What it needs for another kind shows on the listing itself.
  if (entry.kind === "sports") problems.push(...requiredProblems(entry, requiredByEbay));
  if ((parseDollarsToCents(entry.listedPrice) ?? 0) < LOWEST_EBAY_PRICE_CENTS) {
    problems.push("listed price of $0.99 or more");
  }
  // The server saves a card with a listed date as Listed, and only a card on Hold can be listed.
  if (entry.listedDate) problems.push("no listed date (it isn't listed yet)");
  return problems;
}

function gradingProblems(entry: CardEntry): string[] {
  const grader = entry.facts.grader.trim();
  const grade = entry.facts.grade.trim();
  if (grader || grade) {
    const problems: string[] = [];
    if (!GRADERS_ON_EBAY.includes(grader)) problems.push("graded by PSA, Beckett, SGC or CGC");
    if (!GRADE_ON_EBAY.test(grade)) problems.push("grade from 1 to 10");
    return problems;
  }
  if (isGraded(entryTitle(entry)) || CONDITIONS_ON_EBAY.includes(entry.facts.condition)) return [];
  return [entry.facts.condition ? `another condition (eBay has no "${entry.facts.condition}")` : "condition or grade"];
}

function requiredProblems(entry: CardEntry, requiredByEbay: string[]): string[] {
  return requiredByEbay.flatMap((detail) => {
    // Every purchase asks for the player and the sport already.
    if (NEVER_MISSING.includes(detail) || detail === "Player/Athlete") return [];
    if (detail === "Sport") {
      return SPORTS_EBAY_HAS_NO_NAME_FOR.includes(entry.sport) ? [`another sport (eBay has no "${entry.sport}")`] : [];
    }
    const box = BOX_OF_DETAIL[detail];
    if (!box) return [`"${detail}", which CARDLOT has no box for yet`];
    return entry.facts[box.fact].trim() ? [] : [box.label];
  });
}
