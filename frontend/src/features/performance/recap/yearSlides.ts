/** The slides only a year's recap has: its priciest sale, fastest flip and best lot, and the bars of its months. A year
 * holds enough sales for these to mean something. Pure functions. */

import { dayLabel } from "../dateRange";
import type { Sale } from "../performanceApi";
import { money, salesBetween, slices, total } from "../salesLogic";
import { periodOf, type Period } from "../periods";
import type { RecapSlide } from "./recapLogic";

export interface MonthBar {
  /** "Mar 2026". */
  label: string;
  cents: number;
  best: boolean;
}

/** The year's own slides, without those there is nothing to tell on. */
export function yearSlides(sales: Sale[]): RecapSlide[] {
  return [priciestSlide(sales), fastestFlipSlide(sales), bestLotSlide(sales)].filter((slide) => slide !== null);
}

function priciestSlide(sales: Sale[]): RecapSlide {
  const priciest = sales.reduce((best, sale) => (sale.price_cents > best.price_cents ? sale : best));
  return {
    key: "priciest",
    icon: "💎",
    kicker: "Most expensive card sold",
    headline: money(priciest.price_cents),
    text: `${priciest.description}, sold on ${dayLabel(priciest.sold_date)}. No card went for more all year.`,
  };
}

/** The quickest sale that made money: selling fast at a loss is nothing to cheer. The bigger profit wins a tie. */
function fastestFlipSlide(sales: Sale[]): RecapSlide | null {
  const flips = sales.flatMap((sale) =>
    sale.days_to_sell !== null && sale.days_to_sell >= 0 && sale.profit_cents > 0
      ? [{ sale, days: sale.days_to_sell }]
      : [],
  );
  if (!flips.length) return null;
  const { sale, days } = flips.reduce((best, flip) =>
    flip.days < best.days || (flip.days === best.days && flip.sale.profit_cents > best.sale.profit_cents) ? flip : best,
  );
  return {
    key: "fastestFlip",
    icon: "⚡",
    kicker: "Fastest flip",
    headline: days === 0 ? "Same day" : days === 1 ? "1 day" : `${days} days`,
    text: `That is all it took to buy and sell ${sale.description}, for ${money(sale.profit_cents)} in profit.`,
  };
}

/** The lot whose cards earned the most this year. null when it beat no other lot. */
function bestLotSlide(sales: Sale[]): RecapSlide | null {
  const fromLots = sales.filter((sale) => sale.lot);
  if (new Set(fromLots.map((sale) => sale.lot)).size < 2) return null;
  const [first, second] = slices(fromLots, "lot", "profit");
  if (!first || first.value === second?.value) return null;
  return {
    key: "bestLot",
    icon: "🤝",
    kicker: "Best lot",
    headline: first.label,
    text: `The cards sold from it this year made ${money(first.value)} in profit, more than any other lot.`,
  };
}

/** The sales of all twelve months, with the best one marked. */
export function monthBars(year: Period, sales: Sale[], bestMonth: string): MonthBar[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = periodOf("month", `${year.key}-${String(index + 1).padStart(2, "0")}-01`);
    return { label: month.label, cents: total(salesBetween(sales, month), "sales"), best: month.key === bestMonth };
  });
}
