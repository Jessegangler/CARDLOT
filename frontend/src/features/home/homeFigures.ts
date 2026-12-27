// The figures someone can add to the top of their Home (#439), under the two boxes. Every one is a number another page
// works out already, so Home never says something else than Performance or the inventory does.

import { collectsSalesTax } from "../../lib/salesTax";
import { whoIsSeen, type Permission } from "../../lib/whoIsIn";
import { loadInventorySummary, type InventorySummary } from "../inventory/dashboard/summaryApi";
import type { DateRange } from "../performance/dateRange";
import { loadOwnersMoney, type CashNow } from "../performance/ownersMoneyApi";
import { loadSales, type Sale } from "../performance/performanceApi";
import { metricOf, money, show, type ChartMetric } from "../performance/salesLogic";
import { loadShipping, type Shipping } from "../sabo/shippingApi";

/** What the figures are read from. Null: not needed for the chosen ones, not for this person, or it failed. */
export interface FigureData {
  sales: Sale[] | null;
  inventory: InventorySummary | null;
  shipping: Shipping | null;
  cash: CashNow | null;
}

interface FigureKind {
  name: string;
  needs: Permission;
  source: keyof FigureData;
  /** Under the number. Left out for one that goes by the dates picked on Home: those are named instead. */
  hint?: string;
  /** Null shows a dash. */
  words: (data: FigureData) => string | null;
}

const count = (cards: number) => cards.toLocaleString("en-US");

/** From the sales in the picked dates, as in Performance › Overview. */
const ofSales = (name: string, metric: ChartMetric | "days"): FigureKind => ({
  name,
  needs: "see_cost",
  source: "sales",
  // How many days the dates cover counts only for sales per week, which isn't here.
  words: ({ sales }) => sales && show(metric, metricOf(sales, metric, 1)),
});

/** Saved on the server, so a name never gets another meaning. */
export type FigureId =
  | "sales"
  | "profit"
  | "fees"
  | "days_to_sell"
  | "in_stock"
  | "stock_cost"
  | "listed"
  | "to_ship"
  | "cash"
  | "sales_tax";

export const FIGURES: Record<FigureId, FigureKind> = {
  sales: ofSales("Sales", "sales"),
  profit: ofSales("Net profit", "profit"),
  fees: ofSales("Fees paid", "fees"),
  days_to_sell: ofSales("Average days to sell", "days"),
  in_stock: {
    name: "Cards in stock",
    needs: "see_cards",
    source: "inventory",
    hint: "right now",
    words: ({ inventory }) => inventory && count(inventory.cards_in_stock),
  },
  stock_cost: {
    name: "Money tied up",
    needs: "see_cost",
    source: "inventory",
    hint: "what the cards in stock cost",
    words: ({ inventory }) =>
      inventory?.cost_in_stock_cents === undefined ? null : money(inventory.cost_in_stock_cents),
  },
  listed: {
    name: "Cards listed",
    needs: "see_cards",
    source: "inventory",
    hint: "right now",
    words: ({ inventory }) => inventory && count(inventory.cards_listed),
  },
  to_ship: {
    name: "Waiting to ship",
    needs: "see_cards",
    source: "shipping",
    hint: "sales to put in the mail",
    words: ({ shipping }) => shipping && count(shipping.to_ship.length),
  },
  cash: {
    name: "Cash",
    needs: "see_owners",
    source: "cash",
    hint: "in the bank and on hand, by the books",
    words: ({ cash }) => cash && money(cash.money_cents),
  },
  sales_tax: {
    name: "Sales tax owed",
    needs: "see_owners",
    source: "cash",
    hint: "collected and not paid yet, by the books",
    words: ({ cash }) => cash && money(cash.sales_tax_cents),
  },
};

export const FIGURE_IDS = Object.keys(FIGURES) as FigureId[];

/** The ones someone with these permissions can pick. */
export const figuresFor = (may: (permission: Permission) => boolean): FigureId[] =>
  FIGURE_IDS.filter((id) => may(FIGURES[id].needs) && (id !== "sales_tax" || collectsSalesTax()));

/** The picked ones they may see, always in the order of the list. */
export const pickedFigures = (picked: string[], may: (permission: Permission) => boolean): FigureId[] =>
  figuresFor(may).filter((id) => picked.includes(id));

export interface LoadedFigures extends FigureData {
  /** Why a source could not be read. */
  errors: Partial<Record<keyof FigureData, string>>;
}

/** Reads only what the picked figures need. One that fails or is refused leaves the others as they are. */
export async function loadFigures(ids: FigureId[], range: DateRange, today: string): Promise<LoadedFigures> {
  const errors: LoadedFigures["errors"] = {};
  const read = async <T>(source: keyof FigureData, load: () => Promise<T>): Promise<T | null> => {
    if (!ids.some((id) => FIGURES[id].source === source)) return null;
    try {
      return await load();
    } catch (problem) {
      errors[source] = problem instanceof Error ? problem.message : "Could not load.";
      return null;
    }
  };
  const [sales, inventory, shipping, owners] = await Promise.all([
    read("sales", () => loadSales(range.from, range.to)),
    read("inventory", loadInventorySummary),
    read("shipping", loadShipping),
    // This answer goes by whose login asks, so it isn't there while seeing CARDLOT as someone else.
    whoIsSeen() ? null : read("cash", () => loadOwnersMoney(today, today)),
  ]);
  return { sales, inventory, shipping, cash: owners?.cash ?? null, errors };
}
