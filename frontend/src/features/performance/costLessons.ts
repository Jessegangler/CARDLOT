/** Turns avoidable costs into lessons: what went wrong, why, and what to do instead. A lesson shows as soon as a cost
 * with its cause is on record, and says how many costs it comes from. Pure functions, whole cents.
 *
 * The cause is read from the words in the card's notes, so a new kind of cost is one more entry in CAUSES. */

import type { AvoidableCost } from "./avoidableCostsApi";

export interface CostLesson {
  title: string;
  why: string;
  costs: number;
  cents: number;
}

interface Cause {
  words: RegExp;
  title: string;
  why: string;
}

/** The first cause that fits is used, so the narrow ones come before the wide ones. */
const CAUSES: Cause[] = [
  {
    words: /damag|crush|\bbent\b|\btorn\b|destroy|ripped/i,
    title: "Mail it thin and bendable, or as a package. Nothing in between",
    why:
      "Sorting machines bend every letter around rollers, so a stiff or lumpy one gets crushed. A card that has to stay " +
      "stiff is safer sent as a package.",
  },
  {
    words: /wrong address|bad address|undeliver|return(ed)? to sender|came back/i,
    title: "Print the address straight from the order",
    why: "A wrong or missing line sends the card back, and we pay the postage twice.",
  },
  {
    words: /refund|dispute|not as described|complain/i,
    title: "Photograph the front, back and any flaw before listing",
    why: "A refund costs us the sale and the postage. Buyers rarely dispute a flaw they could see in the pictures.",
  },
  {
    words: /\blost\b|never arrived|missing in/i,
    title: "Track every card, and insure the ones over $20",
    why:
      "Without tracking nobody can say where a card went, so we refund the buyer and lose the card too. eBay standard " +
      "envelope tracks and covers up to $20. Above that, send an insured package.",
  },
];

const HIGH_FEES: Omit<Cause, "words"> = {
  title: "Check the postage before listing a cheap card",
  why:
    "Postage and the charge on each order are about the same for a cheap card as for a dear one, so they can eat most " +
    "of a small sale. Send it in a thin envelope, or sell a few cheap cards together.",
};

const LOST = CAUSES.find((cause) => cause.words.test("lost")) as Cause;

/** A card marked lost with no telling note still teaches the lesson of a lost card. */
function causeOf(cost: AvoidableCost): Omit<Cause, "words"> {
  if (cost.kind === "high_fees") return HIGH_FEES;
  return CAUSES.find((cause) => cause.words.test(cost.note)) ?? LOST;
}

/** The most expensive cause first. */
export function learnFrom(costs: AvoidableCost[]): CostLesson[] {
  const lessons = new Map<string, CostLesson>();
  for (const cost of costs) {
    const { title, why } = causeOf(cost);
    const lesson = lessons.get(title) ?? { title, why, costs: 0, cents: 0 };
    lessons.set(title, { ...lesson, costs: lesson.costs + 1, cents: lesson.cents + cost.amount_cents });
  }
  return [...lessons.values()].sort((a, b) => b.cents - a.cents);
}
