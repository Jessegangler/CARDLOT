// Where the business collects sales tax (#431): backend/cardlot/services/sales_tax.py.

import { getJson, putJson } from "../../lib/apiClient";
import { setCollectsSalesTax, type TaxRule } from "../../lib/salesTax";

export type FilingPeriod = "month" | "quarter" | "year";

export interface TaxRate {
  /** As typed, "7.25". "0" from the day the business stops collecting. */
  percent: string;
  /** "2027-07-01". Empty: always. */
  from_date: string;
  /** A show or town with a rate of its own. Empty: the state's usual rate. */
  place: string;
}

export interface StateTax {
  state: string;
  files: FilingPeriod;
  rates: TaxRate[];
  /** Null until the business has answered it, like the two below. */
  shipping_taxed: boolean | null;
  shows_include_tax: boolean | null;
  trade_in_off: boolean | null;
}

export interface SalesTaxSettings {
  home_state: string;
  states: StateTax[];
}

const SALES_TAX = "/api/business/sales-tax";

/** One for each state, and one for each place with a rate of its own. A state that isn't there has no sales tax. */
export interface TaxOnDay {
  home_state: string;
  rules: (TaxRule & { place: string })[];
}

/** What to charge on one day, "2026-12-25". */
export const loadSalesTaxOn = (day: string) => getJson<TaxOnDay>(`${SALES_TAX}/on/${day}`);

export const loadSalesTax = () => getJson<SalesTaxSettings>(SALES_TAX);

export async function saveSalesTax(states: StateTax[]): Promise<SalesTaxSettings> {
  const saved = await putJson<SalesTaxSettings>(SALES_TAX, states);
  setCollectsSalesTax(saved.states.length > 0);
  return saved;
}
