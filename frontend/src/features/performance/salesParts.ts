/** What a bar of sales is made of (#326): what the cards cost, fees and shipping, and what was left. Whole cents. */

import type { Sale } from "./performanceApi";
import { money, total } from "./salesLogic";

export interface SalesParts {
  salesCents: number;
  costCents: number;
  feesCents: number;
  /** What came in after fees for cards whose cost isn't known: not all profit, so it isn't counted as profit. */
  unknownCents: number;
  /** Below zero when the cards and fees cost more than the sales. */
  profitCents: number;
  unknownCards: number;
}

/** The parts always add up to the sales, to the cent. */
export function salesParts(sales: Sale[]): SalesParts {
  const unknown = sales.filter((sale) => sale.cost_known === false);
  const unknownCents = unknown.reduce((sum, sale) => sum + sale.net_cents, 0);
  return {
    salesCents: total(sales, "sales"),
    costCents: sales.reduce((sum, sale) => sum + sale.cost_cents, 0),
    feesCents: total(sales, "fees"),
    unknownCents,
    profitCents: total(sales, "profit") - unknownCents,
    unknownCards: unknown.length,
  };
}

export type PartName = "cost" | "fees" | "unknown" | "profit";

/** How high each part is in the bar, in percent, from the bottom up. Never higher than the sales: with a loss, the cost
 * and fees fill the bar and there is no profit. */
export function partHeights(parts: SalesParts): { name: PartName; percent: number }[] {
  if (parts.salesCents <= 0) return [];
  let left = parts.salesCents;
  const amounts: [PartName, number][] = [
    ["cost", parts.costCents],
    ["fees", parts.feesCents],
    ["unknown", parts.unknownCents],
    ["profit", parts.profitCents],
  ];
  return amounts.flatMap(([name, cents]) => {
    const drawn = Math.min(left, Math.max(0, cents));
    left -= drawn;
    return drawn ? [{ name, percent: (100 * drawn) / parts.salesCents }] : [];
  });
}

export const lossWords = (parts: SalesParts) => (parts.profitCents < 0 ? `Lost ${money(-parts.profitCents)}` : "");

export function costNotKnown(cards: number): string {
  return cards ? `Cost not known for ${cards} ${cards === 1 ? "card" : "cards"}` : "";
}

/** "Sales $500 · cards cost $280 · fees $45 · profit $175". */
export function partsWords(parts: SalesParts): string {
  return [
    `Sales ${money(parts.salesCents)}`,
    `cards cost ${money(parts.costCents)}`,
    parts.feesCents ? `fees ${money(parts.feesCents)}` : "",
    lossWords(parts).toLowerCase() || `profit ${money(parts.profitCents)}`,
    costNotKnown(parts.unknownCards),
  ]
    .filter(Boolean)
    .join(" · ");
}
