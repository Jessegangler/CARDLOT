/**
 * Which accounts the Chart of accounts table shows: the tab (All, Assets, ... Archive), the search, and the sort.
 * Kept apart from the screen so the rules can be tested without rendering it.
 */

import type { Account, AccountKind } from "../../api";

export type ChartTab = "all" | "assets" | "liabilities" | "equity" | "expenses" | "revenue" | "archived";

/** The tabs over the table, as Xero names them, and the account kinds each shows. Archived shows any kind. */
export const CHART_TABS: { tab: ChartTab; label: string; kinds?: AccountKind[] }[] = [
  { tab: "all", label: "All Accounts" },
  { tab: "assets", label: "Assets", kinds: ["asset"] },
  { tab: "liabilities", label: "Liabilities", kinds: ["liability"] },
  { tab: "equity", label: "Equity", kinds: ["capital"] },
  { tab: "expenses", label: "Expenses", kinds: ["cost", "expense"] },
  { tab: "revenue", label: "Revenue", kinds: ["income"] },
  { tab: "archived", label: "Archive" },
];

export type SortColumn = "code" | "name" | "xero_type" | "tax_rate" | "ytd_cents";
export interface Sort {
  column: SortColumn;
  ascending: boolean;
}
export const DEFAULT_SORT: Sort = { column: "code", ascending: true };

/** The accounts on one tab that match the search, sorted. Archived accounts only show on the Archive tab. */
export function visibleAccounts(accounts: Account[], tab: ChartTab, search: string, sort: Sort): Account[] {
  const kinds = CHART_TABS.find((item) => item.tab === tab)?.kinds;
  const needle = search.trim().toLowerCase();
  return accounts
    .filter((account) => (tab === "archived" ? !account.active : account.active))
    .filter((account) => !kinds || kinds.includes(account.kind))
    .filter((account) => !needle || searchText(account).includes(needle))
    .sort((a, b) => compare(a, b, sort));
}

/** How many accounts each tab holds, for the counts on the tabs. */
export function tabCounts(accounts: Account[]): Record<ChartTab, number> {
  const counts = {} as Record<ChartTab, number>;
  for (const { tab } of CHART_TABS) counts[tab] = visibleAccounts(accounts, tab, "", DEFAULT_SORT).length;
  return counts;
}

/** Clicking a column heading sorts by it; clicking it again turns the order around. */
export function nextSort(current: Sort, column: SortColumn): Sort {
  return { column, ascending: current.column === column ? !current.ascending : true };
}

function searchText(account: Account): string {
  return `${account.code ?? ""} ${account.name} ${account.xero_type} ${account.description}`.toLowerCase();
}

function compare(a: Account, b: Account, sort: Sort): number {
  const direction = sort.ascending ? 1 : -1;
  if (sort.column === "ytd_cents") return (a.ytd_cents - b.ytd_cents) * direction;
  if (sort.column === "code") return compareCodes(a, b) * direction;
  return a[sort.column].localeCompare(b[sort.column]) * direction;
}

/** Bank accounts have no code; like Xero, they come first, by name. */
function compareCodes(a: Account, b: Account): number {
  if (a.code === b.code) return a.name.localeCompare(b.name);
  if (a.code === null) return -1;
  if (b.code === null) return 1;
  return a.code.localeCompare(b.code, "en", { numeric: true });
}
