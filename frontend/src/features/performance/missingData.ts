/** What is missing when a figure cannot be shown, and where to fill it in. Pure functions. */

import { ADD_CARDS, BRING_IN_CARDS, type AppLink } from "../../lib/goTo";
import type { Permission } from "../../lib/whoIsIn";
import type { DataCheck, Sale } from "./performanceApi";
import type { Metric, Split } from "./salesLogic";

export interface Missing {
  /** Short enough for a box: "No fees recorded on these sales". */
  short: string;
  /** How to fix it, for the note that opens. */
  how: string;
  /** The bookkeeping screen that fixes it. */
  screen?: { tab: "imports" | "payouts"; label: string };
  /** Or the windows that do. */
  open?: { label: string; link: AppLink; needs: Permission }[];
}

const IMPORTS = { tab: "imports", label: "Open Imports and exports" } as const;
const cardsText = (count: number) => (count === 1 ? "1 sold card" : `${count} sold cards`);

export const NO_INVENTORY: Missing = {
  short: "The inventory database is empty",
  how: "Your sales, profit and what sells best show here, once there are cards. Bring in the spreadsheet you have, or add one card.",
  open: [
    { label: "Bring in a spreadsheet", link: BRING_IN_CARDS, needs: "import_cards" },
    { label: "Add cards", link: ADD_CARDS, needs: "buy" },
  ],
};
const NO_FEES: Missing = {
  short: "No fees recorded on these sales",
  how:
    "Fees are not typed into the inventory. They come from the eBay payout file, or from the inventory sheet's “Sold " +
    "Price After Fee” column.",
  screen: IMPORTS,
};
const NO_PURCHASE_DATES: Missing = {
  short: "No purchase date on these cards",
  how: "Days to sell counts from the purchase date. Fill it in on Card details in the inventory database.",
};

/** Cards marked Sold in the inventory database, with no record of when or for how much. */
export function noSoldDetails(count: number): Missing {
  return {
    short: `${cardsText(count)} ${count === 1 ? "has" : "have"} no sold date or price`,
    how:
      "The inventory database only says Sold for them, so they are not in these figures. Cards you sell in the app get " +
      "both by themselves. For these older ones, import the inventory sheet in Imports and exports: it adds no cards, " +
      "it fills in the blanks.",
    screen: IMPORTS,
  };
}

/** Why there are no sales to show at all, or null when there is simply nothing in the chosen dates. */
export function missingSales(sales: Sale[], check: DataCheck): Missing | null {
  if (sales.length) return null;
  if (check.cards === 0) return NO_INVENTORY;
  return check.sold_without_sale && !check.recorded_sales ? noSoldDetails(check.sold_without_sale) : null;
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
  const notes: Missing[] = [];
  if (check.sold_without_sale && check.recorded_sales) notes.push(noSoldDetails(check.sold_without_sale));
  const noFees = sales.filter((sale) => !sale.fees_known).length;
  if (noFees) {
    notes.push({
      ...NO_FEES,
      short: `Fees not known for ${cardsText(noFees)}`,
      how:
        "The fee rate leaves them out, and their profit is before fees, so it looks better than it is. The fees come " +
        "from the eBay payout file, or from the inventory sheet's “Sold Price After Fee” column.",
    });
  }
  const noPurchaseDate = sales.filter((sale) => sale.days_to_sell === null).length;
  if (noPurchaseDate) {
    notes.push({
      ...NO_PURCHASE_DATES,
      short: `Days to sell leaves out ${cardsText(noPurchaseDate)}: no purchase date`,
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
    "This lists buys saved with “+ Add new inventory” or “+ Add bulk inventory” in the inventory database, once the approver posts them. Cards that came in " +
    "with the inventory sheet have no vendor or channel, so they are not in this list.",
};
