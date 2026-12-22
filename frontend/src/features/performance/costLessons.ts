/** Turns avoidable costs into lessons: what went wrong, why, and what to do instead. A lesson shows as soon as a cost
 * with its cause is on record, and says how many costs it comes from. Pure functions, whole cents.
 *
 * The cause is read from the words on the card or in the note, so a new kind of cost is one more entry in CAUSES. */

import type { AvoidableCost, ExpenseNote } from "./avoidableCostsApi";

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
    words: /postage due|too thick|too big|too heavy|overweight|dimension|surcharge/i,
    title: "Measure and weigh it before buying the label",
    why:
      "The post office goes by thickness, size and weight, so one that is slightly over costs more or comes back. " +
      "Check a packed one of each kind once, then pack them all the same way.",
  },
  {
    words: /wrong address|bad address|undeliver|return(ed)? to|came back/i,
    title: "Print the address from the order, and put ours on every envelope",
    why:
      "A wrong or missing line sends the card back, and we pay the postage twice. With our own address on it, a card " +
      "that can't be delivered at least comes home.",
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
  {
    words: /grading|\b(psa|bgs|sgc|cgc)\b/i,
    title: "Grade a card only when the grade pays for itself",
    why:
      "The fee is the same whatever grade comes back. Look up what the card sells for one grade lower than we hope, " +
      "and send it only if that still covers the card and the fee.",
  },
  {
    words: /bubble|top ?loader|mailers?\b|suppl|sleeves?\b|envelopes?\b|\btape\b/i,
    title: "Settle how we pack before buying supplies in bulk",
    why:
      "When the way we ship changes, what is left over is wasted. Buy a small pack, mail a few that way, and stock up " +
      "once it works.",
  },
  {
    words: /subscri|software|\bapps?\b|membership|free trial/i,
    title: "Cancel what we don't use, before it renews",
    why: "A subscription keeps charging whether we open it or not. Put the renewal date on the calendar when signing up.",
  },
  {
    words: /late fee|\blate\b|penalt|overdraft|interest charge/i,
    title: "Put every due date on the calendar",
    why: "A late fee buys nothing. A reminder a few days early leaves time to pay.",
  },
  {
    words: /overpaid|paid too much|\bfakes?\b|counterfeit|duplicate/i,
    title: "Check what it sold for before buying",
    why:
      "The price paid sets the profit before we ever list the card. Look at recent sold prices, not asking prices, " +
      "and at the card itself, then set a top price and stick to it.",
  },
  {
    words: /\bbooth\b|card show|show table|hotel|parking|\bgas\b/i,
    title: "Work out what a show has to sell before going",
    why: "The table, the drive and the food are spent whether we sell or not. Add them up first and share them on a trip.",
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
  return causeIn(cost.note) ?? LOST;
}

function causeIn(text: string): Cause | undefined {
  return CAUSES.find((cause) => cause.words.test(text));
}

export interface LearnedFromCosts {
  /** The most expensive cause first. */
  lessons: CostLesson[];
  /** Costs a partner wrote down that none of the causes fits, so a partner has to say what we learned. */
  withoutLesson: ExpenseNote[];
}

/** ``answered`` holds the ids of the written costs that a partner wrote a lesson for. */
export function learnFrom(
  costs: AvoidableCost[],
  notes: ExpenseNote[],
  answered = new Set<number>(),
): LearnedFromCosts {
  const lessons = new Map<string, CostLesson>();
  const withoutLesson: ExpenseNote[] = [];
  const add = ({ title, why }: Omit<Cause, "words">, cents: number) => {
    const lesson = lessons.get(title) ?? { title, why, costs: 0, cents: 0 };
    lessons.set(title, { ...lesson, costs: lesson.costs + 1, cents: lesson.cents + cents });
  };
  for (const cost of costs) add(causeOf(cost), cost.amount_cents);
  for (const note of notes) {
    if (answered.has(note.id)) continue;
    const cause = causeIn(note.text);
    if (cause) add(cause, note.amount_cents ?? 0);
    else withoutLesson.push(note);
  }
  return { lessons: [...lessons.values()].sort((a, b) => b.cents - a.cents), withoutLesson };
}
