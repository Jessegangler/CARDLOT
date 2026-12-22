/** Home's highlights and Sabo's tips that come from CARDLOT's own records. Pure functions. */

import type { InventorySummary } from "../inventory/dashboard/summaryApi";
import type { AppLink } from "../operations/history/historyLinks";
import { addDays, dayLabel } from "../performance/dateRange";
import type { Lot } from "../performance/performanceApi";
import { money } from "../performance/salesLogic";
import type { Highlight } from "./outsideNews";

const NEWS_DAYS = 30;

export interface OwnFigures {
  /** This month's sales goal, null without one, and the sales so far. */
  goalCents: number | null;
  soldCents: number;
  lots: Lot[];
  inventory: InventorySummary;
}

export function ownHighlights({ goalCents, soldCents, lots, inventory }: OwnFigures, today: string): Highlight[] {
  const good = { up: true, down: false };
  const highlights: Highlight[] = [];
  if (goalCents && soldCents >= goalCents) {
    const text = `This month's sales goal is hit: ${money(soldCents)} of ${money(goalCents)}.`;
    highlights.push({ text, date: dayLabel(today), ...good });
  }
  const paidBack = lots
    .flatMap((lot) =>
      lot.paid_back_on && lot.paid_back_on > addDays(today, -NEWS_DAYS) ? [[lot.paid_back_on, lot.lot]] : [],
    )
    .sort()
    .reverse();
  for (const [day, lot] of paidBack) {
    highlights.push({ text: `${lot} is paid back. The rest is profit.`, date: dayLabel(day), ...good });
  }
  const back = inventory.next_grading_return;
  if (back) {
    const { grader, expected_return: due, cards } = back;
    const those = `${cards} ${cards === 1 ? "card" : "cards"}`;
    highlights.push(
      due < today
        ? { text: `${those} should have been back from ${grader} by now.`, date: dayLabel(due), up: false, down: true }
        : { text: `${those} due back from ${grader}.`, date: dayLabel(due), up: false, down: false },
    );
  }
  const show = inventory.next_show;
  if (show) {
    const past = show.show_date < today;
    const text = past
      ? `The results of ${show.name} on Whatnot aren't saved yet.`
      : `Next on Whatnot: ${show.name}, with ${show.cards} ${show.cards === 1 ? "card" : "cards"}.`;
    highlights.push({ text, date: dayLabel(show.show_date), up: false, down: past });
  }
  if (inventory.cards_listed) {
    const { cards_listed: cards, listed_value_cents: value } = inventory;
    const text = `${cards} ${cards === 1 ? "card is" : "cards are"} listed, asking ${money(value)} in all.`;
    highlights.push({ text, date: "Right now", up: false, down: false });
  }
  return highlights;
}

export interface Tip {
  text: string;
  link: AppLink;
  button: string;
}

export function saboTips({ lots, inventory }: Pick<OwnFigures, "lots" | "inventory">): Tip[] {
  const tips: Tip[] = [];
  const closest = lots
    .filter((lot) => !lot.paid_back_on && lot.received_cents > 0 && lot.received_cents < lot.cost_cents)
    .sort((a, b) => paidShare(b) - paidShare(a))[0];
  if (closest) {
    tips.push({
      text: `${closest.lot} is ${Math.floor(100 * paidShare(closest))}% paid back. ${money(closest.cost_cents - closest.received_cents)} more and it's all profit.`,
      link: { screen: "inventory", tab: "lots" },
      button: "Open Lots",
    });
  }
  const slow = inventory.attention.listed_too_long;
  if (slow) {
    tips.push({
      text: `${slow} ${slow === 1 ? "listing has" : "listings have"} sat 30 days or more. A lower price might get ${slow === 1 ? "it" : "them"} moving.`,
      link: { screen: "inventory", tab: "db" },
      button: "Open Inventory",
    });
  }
  return tips;
}

function paidShare(lot: Lot): number {
  return lot.received_cents / lot.cost_cents;
}
