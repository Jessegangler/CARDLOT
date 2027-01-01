// Opens a page from anywhere, even a component that has no view model: it asks the app (useAppLogic listens) to
// follow a link in the same shape History and notifications use: { screen, tab?, books?, ops?, sabo?, watch? }.

export type AppLink = Record<string, unknown> & { screen: string };

export const GO_EVENT = "cardlot:go";

export function goTo(link: AppLink): void {
  window.dispatchEvent(new CustomEvent<AppLink>(GO_EVENT, { detail: link }));
}

/** Opens Help (features/help/HelpButton.tsx) over the page someone is on. */
export const HELP_EVENT = "cardlot:help";
export const openHelp = () => window.dispatchEvent(new Event(HELP_EVENT));

/** Bookkeeping › Accounting › Chart of accounts. */
export const CHART_OF_ACCOUNTS: AppLink = { screen: "bookkeeping", books: { tab: "coa", focus: null } };

/** Bookkeeping › Accounting › Bank accounts. */
export const BANK_ACCOUNTS: AppLink = { screen: "bookkeeping", books: { tab: "bank-accounts", focus: null } };

/** Bookkeeping › Reconcile. */
export const RECONCILE: AppLink = { screen: "bookkeeping", books: { tab: "reconcile", focus: null } };

/** Bookkeeping › Sales › Payouts. */
export const PAYOUTS: AppLink = { screen: "bookkeeping", books: { tab: "payouts", focus: null } };

/** What the card table starts with when a link opens it: the cards one of Sabo's watches means (#264), or everything
 * as this person left it. */
export function cardsFor(link: Record<string, unknown>) {
  const { watch, bought, lot, words } = link;
  return watch ? { text: "", only: { watch, bought, lot, words }, at: Date.now() } : null;
}

/** Inventory › Inventory database, with the window open that brings cards in. */
const INVENTORY: AppLink = { screen: "inventory", tab: "db" };
export const BRING_IN_CARDS: AppLink = { ...INVENTORY, open: "spreadsheet" };
export const ADD_CARDS: AppLink = { ...INVENTORY, open: "purchase" };
export const ENTER_A_SALE: AppLink = { ...INVENTORY, open: "sale" };
