// The sales tax the tests charge, as the server would answer it (tests/conftest.py MICHIGAN_TAX).

import type { TaxRule } from "../lib/salesTax";

export const MICHIGAN: TaxRule = {
  state: "MI",
  percent: 6,
  shipping_taxed: false,
  shows_include_tax: true,
  trade_in_off: false,
};

/** The answer of /api/business/sales-tax/on/{day}. */
export const MICHIGAN_ON_DAY = { home_state: "MI", rules: [{ ...MICHIGAN, place: "" }] };
