/**
 * The bookkeeping screens and the top menu that opens them.
 *
 * The menu follows Xero's own top bar (Home, Sales, Reporting, Accounting, Tax), with the same item names, so
 * anyone who knows Xero finds each screen where they expect it. Xero features CARDLOT does not use (quotes,
 * purchase orders, payroll, projects, fixed assets and so on) are left out on purpose.
 */

export type BooksTab =
  | "home"
  | "payouts"
  | "reports"
  | "bank-accounts"
  | "reconcile"
  | "coa"
  | "journals"
  | "month"
  | "year"
  | "sales-tax"
  | "imports";

/** The heading shown above each screen. */
export const SCREEN_TITLES: Record<BooksTab, { title: string; subtitle: string; flow: string }> = {
  home: {
    title: "Dashboard",
    subtitle: "What is waiting on you, the bank accounts, and how the business is doing.",
    flow: "B11",
  },
  payouts: {
    title: "Payouts",
    subtitle: "eBay and Whatnot payouts, filled in from the payout file. Check each one, then approve.",
    flow: "B2",
  },
  reports: {
    title: "Reports",
    subtitle: "Any date range. Click an account to see its entries. Download as CSV.",
    flow: "B9 C",
  },
  "bank-accounts": {
    title: "Bank accounts",
    subtitle: "Every money account: the statement balance next to the balance in CARDLOT.",
    flow: "B7",
  },
  reconcile: {
    title: "Reconcile",
    subtitle: "Each statement line is matched to the books, or coded to an account.",
    flow: "B7",
  },
  coa: { title: "Chart of accounts", subtitle: "Every account the books post to.", flow: "B9 B" },
  journals: {
    title: "Manual journals",
    subtitle: "Drafts wait here for Jesse to post. Posted entries are reversed, never deleted.",
    flow: "B0",
  },
  month: { title: "Month-end close", subtitle: "The app runs the checks. Jesse locks the month.", flow: "B8 A" },
  year: { title: "Year end", subtitle: "The partners' profit split and the package for the accountant.", flow: "B8 C" },
  "sales-tax": {
    title: "Sales tax",
    subtitle: "Michigan sales tax by quarter, and the payment to the state.",
    flow: "B8 B",
  },
  imports: {
    title: "Imports and exports",
    subtitle: "Bring past data in from Xero and the sheets, and take the books out for the accountant.",
    flow: "B10 D",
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
    sections: [[{ label: "Payouts (eBay and Whatnot)", tab: "payouts" }]],
  },
  {
    label: "Reporting",
    sections: [
      [{ label: "All reports", tab: "reports" }],
      [
        { label: "Profit and Loss", tab: "reports", focus: "profit-and-loss" },
        { label: "Balance Sheet", tab: "reports", focus: "balance-sheet" },
        { label: "Trial Balance", tab: "reports", focus: "trial-balance" },
      ],
    ],
  },
  {
    label: "Accounting",
    sections: [
      [
        { label: "Bank accounts", tab: "bank-accounts" },
        { label: "Reconcile", tab: "reconcile" },
      ],
      [
        { label: "Chart of accounts", tab: "coa" },
        { label: "Manual journals", tab: "journals" },
      ],
      [
        { label: "Month-end close", tab: "month" },
        { label: "Year end", tab: "year" },
      ],
      [{ label: "Imports and exports", tab: "imports" }],
    ],
  },
  {
    label: "Tax",
    sections: [[{ label: "Sales tax", tab: "sales-tax" }]],
  },
];

/**
 * The menu under the business name, like Xero's organisation menu: setting up and the settings-like screens.
 * These are shortcuts; each screen also sits under its own top menu.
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

/** What a screen opens on: a payout id, a bank account id, or a report key. */
export type Focus = number | string;

/** Opens a screen, optionally on one thing (see `Focus`). */
export type GoTo = (tab: BooksTab, focus?: Focus) => void;

export interface ScreenProps {
  isApprover: boolean;
  go: GoTo;
  /** What the screen was opened on, if anything. */
  focus?: Focus;
}

/** The record id a screen was opened on, when its focus is an id (payouts and bank accounts). */
export function focusedId(focus: Focus | undefined): number | undefined {
  return typeof focus === "number" ? focus : undefined;
}
