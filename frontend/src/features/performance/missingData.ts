/** What to import or connect when a figure cannot be shown. Pure functions. */

import type { DataCheck, Sale } from "./performanceApi";
import type { Metric, Split } from "./salesLogic";

export interface Missing {
  /** Short enough for a box: "Requires the inventory sheet". */
  short: string;
  /** How to fix it, for the note that opens. */
  how: string;
  /** The bookkeeping screen that fixes it. */
  screen?: { tab: "imports" | "payouts"; label: string };
}

const IMPORTS = { tab: "imports", label: "Open Imports and exports" } as const;
const cardsText = (count: number) => (count === 1 ? "1 sold card" : `${count} sold cards`);

export const NO_INVENTORY: Missing = {
  short: "Requires the inventory sheet",
  how:
    "The inventory is empty. Download the Google Sheet as Excel (.xlsx) and import it as “Inventory sheet” in " +
    "Imports and exports.",
  screen: IMPORTS,
};
export const SHEET_AGAIN: Missing = {
  short: "Requires the sheet again",
  how:
    "Your cards are in, but not what the sold ones sold for. Import the same inventory sheet once more: it adds no " +
    "cards, it fills in each sold date, price and price after fees.",
  screen: IMPORTS,
};
const NO_FEES: Missing = {
  short: "Requires the sale fees",
  how:
    "None of these sales say what was left after fees. That comes from the eBay payout file, or from the inventory " +
    "sheet's “Sold Price After Fee” column.",
  screen: IMPORTS,
};
const NO_PURCHASE_DATES: Missing = {
  short: "Requires purchase dates",
  how: "None of the cards sold here have a purchase date. Fill it in on Card details in the inventory database.",
};

/** Why there are no sales to show at all, or null when there is simply nothing in the chosen dates. */
export function missingSales(sales: Sale[], check: DataCheck): Missing | null {
  if (sales.length) return null;
  if (check.cards === 0) return NO_INVENTORY;
  return check.sold_without_sale ? SHEET_AGAIN : null;
}

/** Why one box has no figure, or null when it can be shown. */
export function missingFigure(metric: Metric, sales: Sale[], check: DataCheck): Missing | null {
  const noSales = missingSales(sales, check);
  if (noSales || sales.length === 0) return noSales;
  if ((metric === "fees" || metric === "feeRate") && !sales.some((sale) => sale.fees_known)) return NO_FEES;
  if (metric === "days" && sales.every((sale) => sale.days_to_sell === null)) return NO_PURCHASE_DATES;
  return null;
}

/** What is left out of figures that are shown, so they are not read as the whole story. */
export function incomplete(sales: Sale[], check: DataCheck): Missing[] {
  if (sales.length === 0) return [];
  const notes: Missing[] = [];
  if (check.sold_without_sale) {
    const cards = cardsText(check.sold_without_sale);
    notes.push({ ...SHEET_AGAIN, short: `${cards} not counted: no sold price or date` });
  }
  const noFees = sales.filter((sale) => !sale.fees_known).length;
  if (noFees) {
    notes.push({
      ...NO_FEES,
      short: `Fees not known for ${cardsText(noFees)}`,
      how:
        "Their profit is before fees, so it looks better than it is. The fees come from the eBay payout file, or " +
        "from the inventory sheet's “Sold Price After Fee” column.",
    });
  }
  return notes;
}

/** Why part of a split has no name, or null when every sale has one. */
export function missingSplit(split: Split, sales: Sale[]): Missing | null {
  const unnamed = sales.filter((sale) => (split === "channel" ? sale.channel === "unknown" : !sale[split])).length;
  if (!unnamed) return null;
  if (split === "channel") {
    return {
      short: `Channel not known for ${cardsText(unnamed)}`,
      how: "The inventory sheet does not say where a card sold. Tick those cards on the Channels page and set it there.",
    };
  }
  return {
    short: `No ${split} filled in on ${cardsText(unnamed)}`,
    how: `Fill in the ${split} on Card details in the inventory database, and it counts here.`,
  };
}

export const NO_EXPENSES: Missing = {
  short: "Requires booked expenses",
  how:
    "Nothing is booked yet. Import the Xero Journal Report for past expenses; new ones count once they are posted in " +
    "Bookkeeping.",
  screen: IMPORTS,
};

export const NO_PURCHASES: Missing = {
  short: "Requires purchases booked in the app",
  how:
    "This lists buys saved with “+ Add new inventory” or “+ Add bulk inventory” in the inventory database, once Jesse posts them. Cards that came in " +
    "with the inventory sheet have no vendor or channel, so they are not in this list.",
};
