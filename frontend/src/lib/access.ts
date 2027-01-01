// Which permission each page needs (#437). Menus, tabs, links, search and the address bar all ask here, so none of them
// leads to a page the person can't open. app/menusFollowPermissions.test.tsx opens every page as every role.

import { uses, type Feature } from "./features";
import { firstStart } from "./firstStart";
import { can, type Permission } from "./whoIsIn";

/** What every page of a screen needs, and what single pages need on top of it. One that isn't here is for everyone. */
const NEEDS: Record<string, { all?: Permission; pages?: Record<string, Permission> }> = {
  calendar: { all: "see_team" },
  performance: { all: "see_cost", pages: { kept: "see_books", owners: "see_owners", fees: "see_books" } },
  inventory: { all: "see_cards", pages: { sales: "see_cost", an: "see_cost", lots: "see_cost" } },
  events: { all: "see_cards" },
  bookkeeping: { all: "see_books" },
  ops: {
    pages: {
      miles: "see_mileage",
      docs: "tax_documents",
      workers: "see_books",
      history: "see_books",
      track: "see_team",
    },
  },
  sabo: { all: "see_cards" },
  notifs: { pages: { history: "see_books" } },
  settings: { pages: { connections: "see_books", setup: "business" } },
};

/** The parts of the business a page is about (#492). It is out of the menus once every one of them is turned off. */
const ABOUT: Record<string, Record<string, Feature[]>> = {
  inventory: { grading: ["grading"], consignment: ["consignment"], low: ["low_value"] },
  events: { all: ["in_person", "whatnot"], shows: ["in_person"], whatnot: ["whatnot"] },
  ops: { miles: ["mileage"], workers: ["workers"] },
  sabo: { deals: ["ebay"], wn: ["whatnot"] },
};

/** Whether the business turned off everything this page is about. */
export function isTurnedOff(screen: string, page?: string): boolean {
  const parts = (page !== undefined && ABOUT[screen]?.[page]) || [];
  return parts.length > 0 && !parts.some(uses);
}

/** Whether a menu shows the page. An old link to one that is turned off still opens, and says so (TurnedOff.tsx). */
export const inMenu = (screen: string, page?: string): boolean => mayOpen(screen, page) && !isTurnedOff(screen, page);

export function mayOpen(screen: string, page?: string): boolean {
  // Only a business that started with it has that list (#441).
  if (screen === "settings" && page === "setup" && !firstStart()) return false;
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

/** The page a link opens, when it names one. */
function pageOf(link: LinkShape): string | undefined {
  const { screen, tab, ops, sabo, settings, settingsTab } = link;
  const pages: Record<string, unknown> = { ops, sabo: sabo ?? tab, settings: settings ?? settingsTab, inventory: tab };
  const page = pages[screen];
  return typeof page === "string" ? page : undefined;
}

export const mayFollow = (link: LinkShape): boolean => mayOpen(link.screen, pageOf(link));

/** Whether search offers the page. */
export const suggests = (link: LinkShape): boolean => inMenu(link.screen, pageOf(link));
