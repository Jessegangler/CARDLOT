import { can } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { loadInventorySummary } from "../inventory/dashboard/summaryApi";
import { loadGoals, loadLots, loadSales } from "../performance/performanceApi";
import { total } from "../performance/salesLogic";
import type { OwnFigures } from "./ownNews";

/** The figures behind Home's own highlights and Sabo's tips. */
export function useOwnFigures(today: string) {
  return useLoad(async (): Promise<OwnFigures> => {
    const monthStart = `${today.slice(0, 7)}-01`;
    const seesCosts = can("see_cost");
    const [goals, sales, lots, inventory] = await Promise.all([
      seesCosts ? loadGoals() : null,
      seesCosts ? loadSales(monthStart, today) : [],
      seesCosts ? loadLots() : [],
      loadInventorySummary(),
    ]);
    return { goalCents: goals?.sales ?? null, soldCents: total(sales, "sales"), lots, inventory };
  }, today);
}
