// Which permission each page needs (#437). Menus, tabs, links, search and the address bar all ask here, so none of them
// leads to a page the person can't open. app/menusFollowPermissions.test.tsx opens every page as every role.

import { can, type Permission } from "./whoIsIn";

/** What every page of a screen needs, and what single pages need on top of it. One that isn't here is for everyone. */
const NEEDS: Record<string, { all?: Permission; pages?: Record<string, Permission> }> = {
  calendar: { all: "see_team" },
  performance: { all: "see_cost", pages: { kept: "see_books", fees: "see_books" } },
  inventory: { all: "see_cards", pages: { sales: "see_cost", an: "see_cost", lots: "see_cost" } },
  events: { all: "see_cards" },
  bookkeeping: { all: "see_books" },
  ops: { pages: { miles: "see_mileage", docs: "tax_documents", history: "see_books", track: "see_team" } },
  sabo: { all: "see_cards" },
  notifs: { pages: { history: "see_books" } },
  settings: { pages: { connections: "see_books" } },
};

export function mayOpen(screen: string, page?: string): boolean {
  const { all, pages = {} } = NEEDS[screen] ?? {};
  const needed = page === undefined ? undefined : pages[page];
  return (!all || can(all)) && (!needed || can(needed));
}

/** Any of the shapes a link in the app has: from a notification, History, search or a button. */
export interface LinkShape {
  screen: string;
  tab?: unknown;
  ops?: unknown;
  sabo?: unknown;
  settings?: unknown;
  settingsTab?: unknown;
}

export function mayFollow(link: LinkShape): boolean {
  const { screen, tab, ops, sabo, settings, settingsTab } = link;
  const pages: Record<string, unknown> = { ops, sabo: sabo ?? tab, settings: settings ?? settingsTab, inventory: tab };
  const page = pages[screen];
  return mayOpen(screen, typeof page === "string" ? page : undefined);
}
