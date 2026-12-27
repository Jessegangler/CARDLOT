/**
 * Sales tax on the screens (#431). A business that collects none never sees a word about it. Set with the business's
 * details, before any page opens. The rates and answers are the server's (backend/cardlot/services/sales_tax.py).
 */

let collects = true;

export function setCollectsSalesTax(does: boolean | undefined): void {
  collects = does ?? true;
}

export const collectsSalesTax = (): boolean => collects;

/** What one state asks on one day, as the server says it (`TaxRule` in sales_tax.py). At percent 0 nothing is taxed. */
export interface TaxRule {
  state: string;
  percent: number;
  /** Null, like the two below: the business hasn't answered it in Settings yet. */
  shipping_taxed: boolean | null;
  /** False: at a show the tax comes on top of the price. */
  shows_include_tax: boolean | null;
  /** True: in a trade only the cash they add is taxed. */
  trade_in_off: boolean | null;
}

export const NO_TAX: TaxRule = {
  state: "",
  percent: 0,
  shipping_taxed: null,
  shows_include_tax: null,
  trade_in_off: null,
};

/** An amount as typed, taken apart. `problem` is a question of the state that nobody has answered yet, or empty. */
export interface Taxed {
  priceCents: number;
  taxCents: number;
  /** What the other person pays in all. */
  paysCents: number;
  problem: string;
}

// Whole numbers all the way, because the server rounds half a cent up and a fraction like 0.0725 isn't exact here.
const WHOLE = 1_000_000;
const partOf = (rule: TaxRule) => Math.round(rule.percent * 10_000);
const onTop = (rule: TaxRule, cents: number) => Math.floor((cents * partOf(rule) + WHOLE / 2) / WHOLE);
function insideOf(rule: TaxRule, cents: number): number {
  const parts = WHOLE + partOf(rule);
  return cents - Math.floor((cents * 2 * WHOLE + parts) / (2 * parts));
}
const unanswered = (rule: TaxRule, question: string) =>
  `CARDLOT doesn't know yet ${question} in ${rule.state}. Check with your state or accountant, then answer it in ` +
  "Settings, under My business.";

/** An amount typed at a show, which has the tax inside or gets it on top. */
export function showTax(rule: TaxRule, typedCents: number): Taxed {
  if (rule.percent && rule.shows_include_tax === false) {
    const taxCents = onTop(rule, typedCents);
    return { priceCents: typedCents, taxCents, paysCents: typedCents + taxCents, problem: "" };
  }
  const taxCents = insideOf(rule, typedCents);
  const problem =
    rule.percent && rule.shows_include_tax === null
      ? unanswered(rule, "if the price at a show has the tax inside or on top")
      : "";
  return { priceCents: typedCents - taxCents, taxCents, paysCents: typedCents, problem };
}

/** The tax on top of a sale we ship or hand over ourselves. */
export function directTax(rule: TaxRule, cardsCents: number, shippingCents: number): Taxed & { taxableCents: number } {
  const taxableCents = cardsCents + (rule.shipping_taxed ? shippingCents : 0);
  const priceCents = cardsCents + shippingCents;
  const taxCents = onTop(rule, taxableCents);
  const isOpen = rule.percent > 0 && shippingCents > 0 && rule.shipping_taxed === null;
  const problem = isOpen ? unanswered(rule, "if shipping is taxed") : "";
  return { priceCents, taxCents, paysCents: priceCents + taxCents, taxableCents, problem };
}

/** The tax inside what our cards counted for in a trade, or only inside the cash they add. */
export function tradeTax(rule: TaxRule, creditCents: number, cashReceivedCents: number): Taxed {
  const taxCents = insideOf(rule, rule.trade_in_off ? cashReceivedCents : creditCents);
  const problem =
    rule.percent && rule.trade_in_off === null ? unanswered(rule, "if a trade-in is taken off what is taxed") : "";
  return { priceCents: creditCents - taxCents, taxCents, paysCents: creditCents, problem };
}
