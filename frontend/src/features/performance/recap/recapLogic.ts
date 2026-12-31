/** The cheery recap of a month, quarter or year that is over: which slides it has and what they say. The figures are the
 * real ones, good or bad; only the tone is always kind. Pure functions. */

import { can } from "../../../lib/whoIsIn";
import { dayLabel, daysIn } from "../dateRange";
import { GOALS, measured, meets, percentOfGoal, showGoal } from "../goalLogic";
import type { Goals, Sale } from "../performanceApi";
import { periodBefore, periodOf, type Period } from "../periods";
import type { PeriodLength } from "../purchases/purchasesLogic";
import { money, salesBetween, slices, total, type Slice, type Split } from "../salesLogic";
import { monthBars, yearSlides, type MonthBar } from "./yearSlides";

export interface GoalResult {
  label: string;
  value: string;
  target: string;
  percent: number;
  reached: boolean;
}

export interface RecapSlide {
  key:
    | "opening"
    | "quiet"
    | "cards"
    | "money"
    | "star"
    | "priciest"
    | "fastestFlip"
    | "bestLot"
    | "bestDay"
    | "bestMonth"
    | "favourite"
    | "goals"
    | "finale"
    // Only in the recap of a card show (features/events/showSlides.ts).
    | "bestHour"
    | "refunds"
    | "brought"
    | "cost"
    | "profit"
    | "compared";
  icon: string;
  /** The small line on top. */
  kicker: string;
  headline: string;
  text: string;
  /** Falls behind the slide. */
  confetti?: boolean;
  goals?: GoalResult[];
  figures?: { label: string; value: string }[];
  months?: MonthBar[];
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Below this share of a goal, "so close" would not be true. */
const NEARLY_PERCENT = 75;

/** "November 2026", "Q3 2026", "2026". */
export function periodName(period: Period): string {
  const year = period.key.slice(0, 4);
  return period.length === "month" ? `${MONTH_NAMES[Number(period.key.slice(5, 7)) - 1]} ${year}` : period.label;
}

const cardsText = (count: number) => (count === 1 ? "1 card" : `${count} cards`);

export function buildRecap(period: Period, allSales: Sale[], goals: Goals): RecapSlide[] {
  const sales = salesBetween(allSales, period);
  const middle = sales.length
    ? [
        cardsSlide(period, sales),
        moneySlide(period, sales, salesBetween(allSales, periodBefore(period))),
        starSlide(sales),
        ...(period.length === "year" ? yearSlides(sales) : []),
        bestDaySlide(sales),
        bestMonthSlide(period, sales),
        favouriteSlide(sales),
      ]
    : [quietSlide(period)];
  const slides = [openingSlide(period), ...middle, goalsSlide(period, sales, goals), finaleSlide(period, sales)];
  return slides.filter((slide) => slide !== null);
}

function openingSlide(period: Period): RecapSlide {
  return {
    key: "opening",
    icon: "🎉",
    kicker: "Your CARDLOT recap",
    headline: `${periodName(period)} is a wrap!`,
    text: "Grab a snack. Here is how it went.",
    confetti: true,
  };
}

function quietSlide(period: Period): RecapSlide {
  return {
    key: "quiet",
    icon: "😌",
    kicker: "Cards sold",
    headline: "A quiet one",
    text: `There are no sales on record for this ${period.length}. The next one starts fresh.`,
  };
}

function cardsSlide(period: Period, sales: Sale[]): RecapSlide {
  const perWeek = (7 * sales.length) / daysIn(period);
  const pace = perWeek >= 1 ? ` That is about ${Math.round(perWeek)} every week.` : "";
  return {
    key: "cards",
    icon: "📦",
    kicker: "Cards sold",
    headline: cardsText(sales.length),
    text: `${sales.length === 1 ? "It" : "They all"} found a new home.${pace}`,
  };
}

function moneySlide(period: Period, sales: Sale[], salesBefore: Sale[]): RecapSlide {
  const sold = total(sales, "sales");
  const profit = total(sales, "profit");
  const before = total(salesBefore, "sales");
  const growth = before > 0 ? Math.round((100 * (sold - before)) / before) : 0;
  const profitText =
    profit > 0
      ? `${money(profit)} of that was net profit.`
      : `Net profit came out at ${money(profit)} after card costs and fees. It happens, and the next ${period.length} starts at zero.`;
  // Only good news is compared here. The full history is one page away on Goals.
  const growthText = growth > 0 ? ` Sales were up ${growth}% on ${periodName(periodBefore(period))}!` : "";
  return { key: "money", icon: "💰", kicker: "Sales", headline: money(sold), text: profitText + growthText };
}

/** The card that earned the most, or that sold for the most when none made a profit. */
function starSlide(sales: Sale[]): RecapSlide {
  const highest = (value: (sale: Sale) => number) =>
    sales.reduce((best, sale) => (value(sale) > value(best) ? sale : best));
  const earner = highest((sale) => sale.profit_cents);
  const earned = earner.profit_cents > 0;
  const star = earned ? earner : highest((sale) => sale.price_cents);
  const profit = earned ? ` and made ${money(star.profit_cents)}` : "";
  return {
    key: "star",
    icon: "⭐",
    kicker: "Star of the show",
    headline: star.description,
    text: `It sold for ${money(star.price_cents)}${profit}. Take a bow!`,
  };
}

function bestDaySlide(sales: Sale[]): RecapSlide | null {
  const [day, count] = mostCommon(sales.map((sale) => sale.sold_date));
  if (count < 2) return null;
  return {
    key: "bestDay",
    icon: "🔥",
    kicker: "Busiest day",
    headline: dayLabel(day),
    text: `${cardsText(count)} sold in a single day.`,
  };
}

function bestMonthSlide(period: Period, sales: Sale[]): RecapSlide | null {
  if (period.length === "month") return null;
  const byMonth = new Map<string, number>();
  for (const sale of sales) {
    const month = sale.sold_date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + sale.price_cents);
  }
  const [first, second] = [...byMonth].sort((a, b) => b[1] - a[1]);
  if (first[1] === second?.[1]) return null;
  const [month, sold] = first;
  if (period.length === "year") return bestMonthOfYearSlide(period, sales, month);
  if (!second) return null;
  return {
    key: "bestMonth",
    icon: "🏆",
    kicker: "Biggest month",
    headline: periodName(periodOf("month", `${month}-01`)),
    text: `${money(sold)} in sales, more than any other month of the ${period.length}.`,
  };
}

/** A year shows all its months, so its best one is told even when it is the only month with sales. */
function bestMonthOfYearSlide(year: Period, sales: Sale[], month: string): RecapSlide {
  const best = periodOf("month", `${month}-01`);
  const sold = salesBetween(sales, best);
  return {
    key: "bestMonth",
    icon: "🏆",
    kicker: "Best month of the year",
    headline: periodName(best),
    text: `${money(total(sold, "sales"))} in sales from ${cardsText(sold.length)}. That one goes on the wall!`,
    months: monthBars(year, sales, month),
  };
}

/** The sport that sold the most cards, or the channel when no sport stands out. */
function favouriteSlide(sales: Sale[]): RecapSlide | null {
  const sport = favourite(
    "sport",
    sales.filter((sale) => sale.sport),
  );
  const channel = favourite(
    "channel",
    sales.filter((sale) => sale.channel !== "unknown"),
  );
  const winner = sport ?? channel;
  if (!winner) return null;
  return {
    key: "favourite",
    icon: "❤️",
    kicker: "Crowd favorite",
    headline: winner.label,
    text: `${winner.value} of the ${cardsText(sales.length)} sold ${sport ? "were" : "went through"} ${winner.label}.`,
  };
}

/** The group with the most cards. null when groups tie for first, or when there is only one: that beat nothing. */
function favourite(split: Split, sales: Sale[]): Slice | null {
  const [first, second] = slices(sales, split, "cards");
  if (!second || first.value === second.value) return null;
  return first;
}

export function goalResults(sales: Sale[], goals: Goals): GoalResult[] {
  return GOALS.flatMap(({ key, label }) => {
    const target = goals[key];
    if (target === null) return [];
    const value = measured(sales, key);
    return [
      {
        label,
        value: showGoal(key, value),
        target: showGoal(key, target),
        percent: percentOfGoal(key, value, target),
        reached: meets(key, value, target),
      },
    ];
  });
}

function goalsSlide(period: Period, sales: Sale[], goals: Goals): RecapSlide {
  const results = goalResults(sales, goals);
  const reached = results.filter((result) => result.reached).length;
  const slide = { key: "goals", icon: "🎯", kicker: "Goals", goals: results } as const;
  if (!results.length) {
    return {
      ...slide,
      headline: "A clean slate",
      text: can("goals")
        ? `No goal was saved for that ${period.length}. Set one on the Goals page and the next recap will cheer for it.`
        : `There is no goal to show for that ${period.length}.`,
    };
  }
  if (reached === results.length) {
    const headline = reached === 1 ? "Goal reached!" : "Every goal reached!";
    return { ...slide, headline, text: "That calls for a victory lap.", confetti: true };
  }
  if (reached) {
    const headline = `${reached} of ${results.length} goals reached!`;
    return { ...slide, headline, text: "Nice work. The rest carry over as something to chase.", confetti: true };
  }
  const nearly = Math.max(...results.map((result) => result.percent)) >= NEARLY_PERCENT;
  return nearly
    ? { ...slide, headline: "So close!", text: `One more good push and it is yours next ${period.length}.` }
    : {
        ...slide,
        headline: "Something to build on",
        text: `Every sale counts, and next ${period.length} is a new shot.`,
      };
}

function finaleSlide(period: Period, sales: Sale[]): RecapSlide {
  const feesUnknown = sales.filter((sale) => !sale.fees_known).length;
  const note = feesUnknown
    ? ` Net profit is before fees on ${cardsText(feesUnknown)}, as those fees are not known.`
    : "";
  return {
    key: "finale",
    icon: "👏",
    kicker: periodName(period),
    headline: "Nice work, team",
    text: `Thanks for a ${period.length} of cards. On to the next one!${note}`,
    confetti: true,
    figures: GOALS.filter((goal) => !goal.optional).map(({ key, label }) => ({
      label,
      value: showGoal(key, measured(sales, key)),
    })),
  };
}

/** The value found most often, and how often. The first one wins a tie. */
function mostCommon(values: string[]): [string, number] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].reduce((best, one) => (one[1] > best[1] ? one : best));
}

const NOTE_LENGTHS: PeriodLength[] = ["month", "quarter", "year"];

/** The recaps that get a sticky note: the last month, quarter and year to end, until they were watched. */
export function recapsForNotes(today: string, watched: string[]): Period[] {
  return NOTE_LENGTHS.map((length) => periodBefore(periodOf(length, today))).filter(
    (period) => !watched.includes(period.key),
  );
}

/** Green when every goal was reached, red when one was not, yellow when there was no goal to reach. */
export type NoteColor = "green" | "red" | "yellow";

export function noteColor(period: Period, allSales: Sale[], goals: Goals): NoteColor {
  const results = goalResults(salesBetween(allSales, period), goals);
  if (!results.length) return "yellow";
  return results.every((result) => result.reached) ? "green" : "red";
}
