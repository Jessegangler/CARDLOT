import { NO_TAX, type TaxRule } from "../../lib/salesTax";
import { useLoad } from "../bookkeeping/useLoad";
import { loadSalesTaxOn } from "./salesTaxApi";

export interface SalesTaxOn {
  /** "" until it is known, or while the business has no state. */
  homeState: string;
  /** The state's usual rate that day. Null while the server hasn't said, so nothing is saved with a wrong tax. */
  ruleFor: (state: string) => TaxRule | null;
  error: string;
}

/** The sales tax on one day, "2026-12-25". Empty: not picked yet. */
export function useSalesTaxOn(day: string): SalesTaxOn {
  const { data, loading, error } = useLoad(async () => (day ? loadSalesTaxOn(day) : null), day);
  const known = loading || error ? null : data;
  const ruleFor = (state: string) =>
    known ? (known.rules.find((rule) => rule.state === state.trim().toUpperCase() && !rule.place) ?? NO_TAX) : null;
  return { homeState: data?.home_state ?? "", ruleFor, error };
}
