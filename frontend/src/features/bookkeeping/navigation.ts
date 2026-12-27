/**
 * The bookkeeping screens and the top menu that opens them.
 *
 * The menu follows Xero's own top bar (Home, Sales, Reporting, Accounting, Tax), with the same item names, so
 * anyone who knows Xero finds each screen where they expect it. Only what CARDLOT uses is here: sales are paid at the
 * sale on eBay, Whatnot and at shows, so there are no invoices, quotes or customers, and Xero's fixed assets,
 * documents, aging reports and contractor 1099s are left out on purpose. Imports and exports is a set-up tool, so it
 * sits under the business name rather than on the top bar.
 */

import { uses } from "../../lib/features";
import type { BookWord } from "../help/words";

/** The platforms that pay out which the business still uses (#492), by name. */
export const payoutPlatforms = (): string[] => [
  ...(uses("ebay") ? ["eBay"] : []),
  ...(uses("whatnot") ? ["Whatnot"] : []),
];

export type BooksTab =
  | "home"
  | "sales"
  | "payouts"
  | "reports"
  | "bank-accounts"
  | "reconcile"
  | "bank-rules"
  | "coa"
  | "journals"
  | "month"
  | "year"
  | "sales-tax"
  | "imports";

/** The heading shown above each screen, and the bookkeeping words on it to explain there. */
export const SCREEN_TITLES: Record<BooksTab, { title: string; subtitle: string; words?: BookWord[] }> = {
  home: {
    title: "Dashboard",
    subtitle: "What is waiting on you, the bank accounts, and how the business is doing.",
    words: ["post", "draft", "reconcile"],
  },
  sales: {
    title: "Sales overview",
    subtitle: "What sold where: income per channel for any dates. Check the yearly totals against the 1099-Ks.",
  },
  payouts: {
    title: "Payouts",
    words: ["post", "draft", "cost of goods"],
    // Read when shown, not when the app loads: what the business uses is only known then.
    get subtitle() {
      const from = payoutPlatforms().join(" and ");
      return `${from ? `${from} payouts` : "Payouts"}, filled in from the payout file. Check each one, then approve.`;
    },
  },
  reports: {
    title: "Reports",
    subtitle: "Any dates, side by side with earlier periods. Click a number to see what is behind it.",
  },
  "bank-accounts": {
    title: "Bank accounts",
    subtitle: "Every money account: the statement balance next to the balance in CARDLOT.",
    words: ["reconcile"],
  },
  reconcile: {
    title: "Reconcile",
    subtitle: "Each statement line is matched to the books, or coded to an account.",
    words: ["reconcile", "post"],
  },
  "bank-rules": {
    title: "Bank rules",
    subtitle: "Text on a statement line and the account it goes to. Reconcile suggests it; nothing books on its own.",
  },
  coa: {
    title: "Chart of accounts",
    subtitle: "Every account the books post to.",
    words: ["post", "debit and credit", "clearing"],
  },
  journals: {
    title: "Manual journals",
    subtitle: "Every journal, the cost of goods sold ones included. Click one to see its debits and credits.",
    words: ["post", "draft", "debit and credit"],
  },
  month: {
    title: "Month-end close",
    subtitle: "The app runs the checks. The approver locks the month.",
    words: ["reconcile", "draft", "clearing"],
  },
  year: {
    title: "Tax time",
    subtitle: "Everything the accountant needs for the year, in one download, and the profit split.",
    words: ["draw", "capital"],
  },
  "sales-tax": {
    title: "Sales tax",
    subtitle: "What to file for each state, and the payment to the state.",
  },
  imports: {
    title: "Imports and exports",
    subtitle: "Start your books, bring past data in, and take the books out for the accountant.",
  },
};

/** What a menu item opens: a screen, and optionally what that screen opens on (for example one report). */
export interface Destination {
  tab: BooksTab;
  focus?: Focus;
}

export interface MenuItem extends Destination {
  label: string;
}

/**
 * One entry on the top bar. A menu with `items` drops down; Home has none and opens its screen directly.
 * Items are grouped into sections, drawn with a line between them, as Xero does.
 */
export interface Menu {
  label: string;
  home?: BooksTab;
  sections?: MenuItem[][];
}

export const MENUS: Menu[] = [
  { label: "Home", home: "home" },
  {
    label: "Sales",
    sections: [
      [
        { label: "Sales overview", tab: "sales" },
        {
          get label() {
            const from = payoutPlatforms().join(" and ");
            return from ? `Payouts (${from})` : "Payouts";
          },
          tab: "payouts",
        },
      ],
    ],
  },
  {
    label: "Reporting",
    sections: [
      [{ label: "All reports", tab: "reports" }],
      [
        { label: "Profit and Loss", tab: "reports", focus: "profit-and-loss" },
        { label: "Balance Sheet", tab: "reports", focus: "balance-sheet" },
        { label: "Trial Balance", tab: "reports", focus: "trial-balance" },
        { label: "Account Transactions", tab: "reports", focus: "account-transactions" },
        { label: "Journal Report", tab: "reports", focus: "journal-report" },
      ],
    ],
  },
  {
    label: "Accounting",
    sections: [
      [
        { label: "Bank accounts", tab: "bank-accounts" },
        { label: "Reconcile", tab: "reconcile" },
        { label: "Bank rules", tab: "bank-rules" },
      ],
      [
        { label: "Chart of accounts", tab: "coa" },
        { label: "Manual journals", tab: "journals" },
      ],
      [{ label: "Month-end close", tab: "month" }],
    ],
  },
  {
    label: "Tax",
    sections: [
      [
        { label: "Sales tax", tab: "sales-tax" },
        { label: "Tax time (year end)", tab: "year" },
      ],
    ],
  },
];

/**
 * The menu under the business name, like Xero's organisation menu: setting up and the settings-like screens.
 * Imports and exports lives only here; the others are shortcuts to screens that also sit under a top menu.
 */
export const ORGANISATION_MENU: MenuItem[][] = [
  [{ label: "Imports and exports", tab: "imports" }],
  [
    { label: "Chart of accounts", tab: "coa" },
    { label: "Month-end close and lock dates", tab: "month" },
    { label: "Sales tax", tab: "sales-tax" },
  ],
];

/** The menu a screen belongs to, so the top bar can underline it. Home's own screen belongs to Home. */
export function menuOf(tab: BooksTab): Menu | undefined {
  return MENUS.find((menu) => menu.home === tab || menu.sections?.some((items) => items.some((i) => i.tab === tab)));
}

/** What a screen opens on: a payout id, a bank account id, a journal id, or a report key, for Account
 * Transactions with an account and dates (screens/reports/reportList.ts). */
export type Focus = number | string;

/** Opens a screen, optionally on one thing (see `Focus`). */
export type GoTo = (tab: BooksTab, focus?: Focus) => void;

export interface ScreenProps {
  isApprover: boolean;
  go: GoTo;
  /** What the screen was opened on, if anything. */
  focus?: Focus;
}

/** The record id a screen was opened on, when its focus is an id (payouts, bank accounts and journals). */
export function focusedId(focus: Focus | undefined): number | undefined {
  return typeof focus === "number" ? focus : undefined;
}
