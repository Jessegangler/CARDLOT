/** Search from anywhere (#148): what GET /api/search returns, the pages found by name, and the order the list is
 * walked with the arrow keys. Pure functions. */

import { OwnerWord } from "../../lib/owners";
import { MENUS, payoutPlatforms } from "../bookkeeping/navigation";
import { SETTINGS_TABS } from "../settings/SettingsView";

export type FoundKind = "card" | "sale" | "payout" | "entry" | "receipt";

export interface Found {
  kind: FoundKind;
  title: string;
  detail: string;
  card_id: number | null;
  entry_id: number | null;
  payout_id: number | null;
}

export interface FoundGroup {
  kind: FoundKind;
  total: number;
  results: Found[];
}

export interface SearchAnswer {
  query: string;
  groups: FoundGroup[];
}

/** Where a page lives, in the shape the app's links take (goToLink in features/home/viewModel.js). */
export interface PageLink {
  screen: string;
  tab?: string;
  books?: { tab: string; focus: string | null };
  ops?: string;
  settings?: string;
  events?: { tab: string };
}

export interface Page {
  title: string;
  where: string;
  link: PageLink;
  // False while there is nothing to open there; left out where the page is always offered.
  isOffered?: () => boolean;
}

export const GROUP_TITLES: Record<FoundKind | "page", string> = {
  page: "Pages",
  card: "Cards",
  sale: "Sales",
  payout: "Payouts",
  entry: "Bookkeeping entries",
  receipt: "Receipts",
};

/** Every page reachable from the menus, so "month-end" or "mileage" finds its page. */
export const PAGES: Page[] = [
  { title: "Home", where: "Top bar", link: { screen: "home" } },
  { title: "Performance", where: "Top bar", link: { screen: "performance" } },
  { title: "Inventory", where: "Top bar", link: { screen: "inventory" } },
  { title: "Events", where: "Top bar", link: { screen: "events" } },
  { title: "Card shows", where: "Events", link: { screen: "events", events: { tab: "shows" } } },
  { title: "Whatnot streams", where: "Events", link: { screen: "events", events: { tab: "whatnot" } } },
  { title: "Inventory database", where: "Inventory", link: { screen: "inventory", tab: "db" } },
  { title: "Bookkeeping", where: "Top bar", link: { screen: "bookkeeping", books: { tab: "home", focus: null } } },
  { title: "Operations", where: "Top bar", link: { screen: "ops" } },
  { title: "Sabo", where: "Top bar", link: { screen: "sabo" } },
  { title: "Business calendar", where: "Extra tools", link: { screen: "calendar" } },
  { title: "Documents", where: "Extra tools", link: { screen: "ops", ops: "docs" } },
  {
    get title() {
      return `${OwnerWord()} money`;
    },
    where: "Documents",
    link: { screen: "ops", ops: "docs" },
  },
  { title: "Mileage log", where: "Extra tools", link: { screen: "ops", ops: "miles" } },
  ...SETTINGS_TABS.map(([key, label]) => ({
    title: label,
    where: "Settings",
    link: { screen: "settings", settings: key },
  })),
  ...MENUS.flatMap((menu) =>
    (menu.sections ?? []).flat().map((item) => ({
      // Read when searched: the name follows what the business uses (#492).
      get title() {
        return item.label;
      },
      // Without eBay and Whatnot there is no payout page to suggest; a past payout is still found by itself.
      isOffered: () => item.tab !== "payouts" || payoutPlatforms().length > 0,
      where: `Bookkeeping › ${menu.label}`,
      link: {
        screen: "bookkeeping",
        books: { tab: item.tab, focus: typeof item.focus === "string" ? item.focus : null },
      },
    })),
  ),
];

/** Pages whose name has every typed word, best first: names that start with the words. */
export function matchingPages(text: string, pages: Page[] = PAGES): Page[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const startsLater = (page: Page) => Number(!page.title.toLowerCase().startsWith(words[0]));
  const matching = pages.filter(
    (page) => (page.isOffered?.() ?? true) && words.every((word) => page.title.toLowerCase().includes(word)),
  );
  // The same screen can sit under two menus (Chart of accounts); show it once.
  const once = matching.filter((page, index) => matching.findIndex((other) => other.title === page.title) === index);
  return once.sort((a, b) => startsLater(a) - startsLater(b)).slice(0, 5);
}

export type Row = { kind: "page"; page: Page } | { kind: "found"; found: Found } | { kind: "all-cards"; total: number };

export interface ShownGroup {
  key: FoundKind | "page";
  title: string;
  rows: Row[];
}

/** The groups in the order shown, with "See all N cards" under Cards when there are more. An exact serial
 * (CL-000412) puts Cards first. */
export function shownGroups(text: string, answer: SearchAnswer | null, pages: Page[]): ShownGroup[] {
  const groups: ShownGroup[] = [];
  const pageGroup: ShownGroup = {
    key: "page",
    title: GROUP_TITLES.page,
    rows: pages.map((page) => ({ kind: "page", page })),
  };
  if (pages.length) groups.push(pageGroup);
  for (const group of answer?.groups ?? []) {
    const rows: Row[] = group.results.map((found) => ({ kind: "found", found }));
    if (group.kind === "card" && group.total > group.results.length) {
      rows.push({ kind: "all-cards", total: group.total });
    }
    groups.push({ key: group.kind, title: GROUP_TITLES[group.kind], rows });
  }
  if (/^cl-?\d+$/i.test(text.trim())) groups.sort((a, b) => Number(b.key === "card") - Number(a.key === "card"));
  return groups;
}

export function rowsInOrder(groups: ShownGroup[]): Row[] {
  return groups.flatMap((group) => group.rows);
}

/** "/" opens search unless a box has the cursor. Ctrl+K (Cmd+K on a Mac) opens it from anywhere. */
export function opensSearch(event: { key: string; ctrlKey: boolean; metaKey: boolean; target: EventTarget | null }) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") return true;
  if (event.key !== "/" || event.ctrlKey || event.metaKey) return false;
  const element = event.target as HTMLElement | null;
  if (!element?.tagName) return true;
  return !["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName) && !element.isContentEditable;
}
