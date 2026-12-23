// Opens a page from anywhere, even a component that has no view model: it asks the app (useAppLogic listens) to
// follow a link in the same shape History and notifications use: { screen, tab?, books?, ops?, sabo? }.

export type AppLink = Record<string, unknown> & { screen: string };

export const GO_EVENT = "cardlot:go";

export function goTo(link: AppLink): void {
  window.dispatchEvent(new CustomEvent<AppLink>(GO_EVENT, { detail: link }));
}

/** Bookkeeping › Accounting › Chart of accounts. */
export const CHART_OF_ACCOUNTS: AppLink = { screen: "bookkeeping", books: { tab: "coa", focus: null } };
