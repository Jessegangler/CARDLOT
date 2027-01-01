/** What the Performance tab loads: sales and expenses (backend/cardlot/routes/performance.py). Whole cents. */

import { getJson, putJson } from "../../lib/apiClient";

/** One card sold and kept sold. */
export interface Sale {
  card_id: number;
  serial: string;
  description: string;
  sport: string;
  lot: string;
  /** "unknown" for a sale that came in with the inventory sheet, which doesn't say where a card sold. */
  channel: string;
  sold_date: string;
  price_cents: number;
  /** After fees and shipping; the sold price while the fees are not known. */
  net_cents: number;
  fees_known: boolean;
  cost_cents: number;
  profit_cents: number;
  /** False for a card of ours with no cost filled in. Older servers leave it out. */
  cost_known?: boolean;
  /** Came in with the inventory sheet, so its fees may not be in the books. The app books its own sales' fees. */
  from_sheet?: boolean;
  days_to_sell: number | null;
  /** Where the card is kept now, to find it when packing the order. */
  location?: string;
  /** The card's saved details (#100); blank when nobody filled them in. Older servers leave them out. */
  player?: string;
  team?: string;
  year?: string;
  rookie?: boolean;
}

/** One expense account's booked total in one month ("2026-12"). */
export interface ExpenseRow {
  month: string;
  account_id: number;
  code: string;
  name: string;
  amount_cents: number;
}

/** What there is to work with, so an empty figure can say what is missing. */
export interface DataCheck {
  cards: number;
  /** Sold cards with a date and price, whatever the dates. */
  recorded_sales: number;
  /** Cards that came in as sold, without a sold price or date. */
  sold_without_sale: number;
  booked_expenses: number;
  booked_purchases: number;
}

export function loadDataCheck(): Promise<DataCheck> {
  return getJson<DataCheck>("/api/performance/data-check");
}

export function loadSales(from: string, to: string): Promise<Sale[]> {
  return getJson<Sale[]>(`/api/performance/sales?date_from=${from}&date_to=${to}`);
}

export function loadExpenses(from: string, to: string): Promise<ExpenseRow[]> {
  return getJson<ExpenseRow[]>(`/api/performance/expenses?date_from=${from}&date_to=${to}`);
}

/** What isn't in the profit in one month (backend services/beside_profit.py), and how much of the month is booked. */
export interface MonthBeside {
  month: string;
  new_cards_cents: number;
  sales_tax_cents: number;
  draws_cents: number;
  /** Entries that count, and drafts that don't yet. */
  booked: number;
  drafts: number;
}

/** The twelve months of a year. */
export function loadBesideProfit(year: number): Promise<MonthBeside[]> {
  return getJson<MonthBeside[]>(`/api/performance/beside-profit?year=${year}`);
}

/** One lot against its cost, over all time (backend/cardlot/services/lots.py). */
export interface Lot {
  lot: string;
  bought_on: string | null;
  cards_sold: number;
  /** Or given away. */
  cards_lost: number;
  cards_in_stock: number;
  /** The whole lot, `low_value_cost_cents` included. */
  cost_cents: number;
  /** What the logged cards were bought for: without the fees when buying, and without grading since. */
  logged_paid_cents: number;
  /** What grading its cards cost since, also of the ones that are sold. */
  grading_cents: number;
  /** The part of the cost in low-value cards, which were never logged one by one. */
  low_value_cost_cents: number;
  /** How many those are. Null when nobody counted them. */
  low_value_cards: number | null;
  /** What they may bring in, at the average price low-value cards sold for so far. Their cost while none were sold. */
  low_value_worth_cents: number;
  received_cents: number;
  in_stock_cost_cents: number;
  listed_value_cents: number;
  paid_back_on: string | null;
  /** The lot it was split off from, and what that one was bought for. */
  part_of: string | null;
  part_of_bought_cents: number | null;
  /** Sold cards whose sale is not recorded, so `received_cents` is too low. */
  sales_missing: number;
}

export function loadLots(): Promise<Lot[]> {
  return getJson<Lot[]>("/api/performance/lots");
}

/** Says where sales from the inventory sheet happened. */
export function saveSheetChannel(cardIds: number[], channel: string): Promise<{ changed: number }> {
  return putJson<{ changed: number }>("/api/performance/sheet-channel", { card_ids: cardIds, channel });
}

export type GoalMetric = "sales" | "profit" | "cards" | "days" | "gross" | "margin" | "average" | "fee_rate";
/** What to reach every month: cents, cards or whole percent. For days to sell and the fee rate it is the most it may be.
 * null is no goal. */
export type Goals = Record<GoalMetric, number | null>;

/** How often a goal is meant: every month (the default), quarter or year (#262). */
export type GoalPeriod = "month" | "quarter" | "year";

/** Monthly goals keep their old address; the server treats no period as monthly. */
const goalsPath = (period: GoalPeriod) =>
  period === "month" ? "/api/performance/goals" : `/api/performance/goals?period=${period}`;

export function loadGoals(period: GoalPeriod = "month"): Promise<Goals> {
  return getJson<Goals>(goalsPath(period));
}

export function saveGoal(metric: GoalMetric, target: number | null, period: GoalPeriod = "month"): Promise<Goals> {
  return putJson<Goals>(goalsPath(period), { [metric]: target });
}

/** What a goal was from the period starting `starts` on (#516). A null target: it was taken away then. */
export interface GoalTarget {
  metric: GoalMetric;
  starts: string;
  target: number | null;
}

export function loadGoalTargets(period: GoalPeriod = "month"): Promise<GoalTarget[]> {
  return getJson<GoalTarget[]>(`/api/performance/goals/history?period=${period}`);
}

/** Who sees each goal (#516). A goal that isn't in `audiences` is for everyone who may see profit. */
export interface GoalAudiences {
  /** The roles there are to pick from. `own_name` is null for a ready-made one. */
  roles: { key: string; own_name: string | null }[];
  audiences: Partial<Record<GoalMetric, string[]>>;
}

const audiencesPath = (period: GoalPeriod) => `/api/performance/goals/audiences?period=${period}`;

export function loadGoalAudiences(period: GoalPeriod): Promise<GoalAudiences> {
  return getJson<GoalAudiences>(audiencesPath(period));
}

/** `roles` null: everyone who may see profit. */
export function saveGoalAudience(metric: GoalMetric, roles: string[] | null, period: GoalPeriod) {
  return putJson<GoalAudiences>(audiencesPath(period), { metric, roles });
}

export type OutsideSourceKey = "ebay" | "whatnot" | "youtube";

/** What one outside service counts (backend/cardlot/services/outside_analytics.py). */
export interface OutsideFigures {
  state: "not_connected" | "ready" | "error";
  error: string;
  /** null when the service does not give that figure. */
  figures: Record<string, number | null>;
  /** The Whatnot show that was counted; empty for the others. */
  show_title: string;
  show_date: string;
  /** When the server read the figures from the service. */
  read_at?: string;
}

/** eBay's views of each card listed now, by item number (#395). A listing it has no figure for isn't in `views`. */
export interface ListingViews {
  state: "not_connected" | "ready" | "error";
  error: string;
  views: Record<string, number>;
  since: string;
  until: string;
  /** Listings that were not asked about, because there are too many for one look. */
  left_out: number;
}

export const loadListingViews = () => getJson<ListingViews>("/api/performance/listing-views");

export function loadOutsideFigures(source: OutsideSourceKey): Promise<OutsideFigures> {
  return getJson<OutsideFigures>(`/api/performance/outside-analytics/${source}`);
}
