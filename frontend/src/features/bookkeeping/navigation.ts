/** The bookkeeping screens, in menu order, and how one screen opens another. */

export type BooksTab = "home" | "payouts" | "reconcile" | "journals" | "month" | "reports" | "year" | "coa";

export const BOOKS_TABS: { tab: BooksTab; label: string; title: string; subtitle: string; flow: string }[] = [
  {
    tab: "home",
    label: "Dashboard",
    title: "Dashboard",
    subtitle: "Drop files here. Everything waiting on you.",
    flow: "B11",
  },
  {
    tab: "payouts",
    label: "Payouts",
    title: "Payouts",
    subtitle: "Filled in by the app from the payout file. Check it, then approve.",
    flow: "B2",
  },
  {
    tab: "reconcile",
    label: "Reconcile",
    title: "Reconcile",
    subtitle: "Each statement line is matched to the books, or coded to an account.",
    flow: "B7",
  },
  {
    tab: "journals",
    label: "Journals",
    title: "Journals",
    subtitle: "Drafts wait here for Jesse to post. Posted entries are reversed, never deleted.",
    flow: "B0",
  },
  {
    tab: "month",
    label: "Month end",
    title: "Month end",
    subtitle: "The app runs the checks. Jesse locks the month.",
    flow: "B8 A",
  },
  {
    tab: "reports",
    label: "Reports",
    title: "Reports",
    subtitle: "Any date range. Click an account to see its entries. Download as CSV.",
    flow: "B9 C",
  },
  {
    tab: "year",
    label: "Year end",
    title: "Year end",
    subtitle: "Sales tax, the profit split and the package for the accountant.",
    flow: "B8 B, C",
  },
  {
    tab: "coa",
    label: "Chart of accounts",
    title: "Chart of accounts",
    subtitle: "The Xero chart, as imported.",
    flow: "B9 B",
  },
];

/** Opens a screen; `focus` picks what it opens on (a payout id, or a bank account id). */
export type GoTo = (tab: BooksTab, focus?: number) => void;

export interface ScreenProps {
  isApprover: boolean;
  go: GoTo;
  /** The payout or account the screen was opened on, if any. */
  focus?: number;
}
