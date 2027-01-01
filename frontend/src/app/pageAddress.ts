// The open page as an address (#/inventory/db), so refresh stays on it and the browser's back button goes to the page
// before. Only the page is in it: what was typed or filtered there, and any open window, is not.

import { SCREEN_TITLES } from "../features/bookkeeping/navigation";
import { inMenu, isTurnedOff, mayOpen } from "../lib/access";

/** A tab of Events, or with `showId` the page of that card show, or of that finished Whatnot stream. */
export interface EventsPage {
  tab: string;
  showId?: number | null;
}

/** The parts of the app's state (appLogic.js) that say which page is open. */
export interface PageState {
  screen: string;
  tab: string;
  eventsPage: EventsPage;
  perfPage: string;
  bk: { tab: string; focus?: number | string | null };
  ops: { tab: string };
  sabo: { tab: string };
  nTab: string;
  settingsTab?: string;
}

/** The pages inside each screen. An address that names none of these opens the screen's first page. */
const PAGES: Record<string, string[]> = {
  home: [],
  calendar: [],
  performance: ["overview", "kept", "owners", "profit", "best", "fees", "channels", "lots", "marketing", "goals"],
  inventory: ["dash", "db", "an", "lots", "grading", "consignment", "low", "sales", "returns"],
  events: ["all", "shows", "whatnot"],
  bookkeeping: Object.keys(SCREEN_TITLES),
  ops: ["miles", "docs", "workers", "history", "track"],
  sabo: ["home", "sell", "deals", "buy", "ops", "wn", "watches"],
  notifs: ["inbox", "history"],
  // "beta-testing" goes with the DEVELOPMENT TOOLS (#475).
  settings: ["notifications", "account", "users", "business", "backups", "connections", "setup", "beta-testing"],
};

/** Every screen with pages of its own. */
export const SCREENS = Object.keys(PAGES).filter((screen) => PAGES[screen].length);

function openPage(state: PageState): string | undefined {
  switch (state.screen) {
    case "performance":
      return state.perfPage;
    case "inventory":
      return state.tab;
    case "events":
      return state.eventsPage.tab;
    case "bookkeeping":
      return state.bk.tab;
    case "ops":
      return state.ops.tab;
    case "sabo":
      return state.sabo.tab;
    case "notifs":
      return state.nTab;
    case "settings":
      return state.settingsTab ?? "notifications";
  }
}

/** The pages of a screen its menu shows this person, in that order. */
export const openPages = (screen: string): string[] => PAGES[screen].filter((page) => inMenu(screen, page));

/** Whether a menu has anything to open there. */
export const hasOpenPage = (screen: string): boolean =>
  PAGES[screen].length ? openPages(screen).length > 0 : mayOpen(screen);

/** The open page as "events/shows" when the business turned it off (#492), or null. */
export function turnedOffPage(state: PageState): string | null {
  const page = openPage(state);
  return isTurnedOff(state.screen, page) ? `${state.screen}/${page}` : null;
}

/** What opens a screen from the top bar: `state` as it is, or its first page when the one it would open is turned off. */
export const opening = (state: PageState): Partial<PageState> =>
  turnedOffPage(state) ? pageAt(`${state.screen}/${openPages(state.screen)[0]}`, state) : state;

/** What to change in the state when its page isn't one this person may open: to the first one of that screen that is,
 * and otherwise to Home. Null when the page is fine. */
export function insteadOf(state: PageState): Partial<PageState> | null {
  if (!(state.screen in PAGES) || mayOpen(state.screen, openPage(state))) return null;
  return hasOpenPage(state.screen)
    ? pageAt(`${state.screen}/${openPages(state.screen)[0]}`, state)
    : { screen: "home" };
}

/** The address of the open page, or null before the app is open (starting, or the sign-in screen). */
export function addressOf(state: PageState): string | null {
  if (!(state.screen in PAGES)) return null;
  if (state.screen === "home") return "#/";
  const focus = { bookkeeping: state.bk.focus, events: state.eventsPage.showId }[state.screen];
  const parts = [state.screen, openPage(state), focus].filter((part) => part !== undefined && part !== null);
  return `#/${parts.map((part) => encodeURIComponent(part as string | number)).join("/")}`;
}

/** What to change in the state to open the page an address names. An address nobody knows opens Home. */
export function pageAt(address: string, state: PageState): Partial<PageState> {
  const [screen, named, focusText] = address.replace(/^#\/?/, "").split("/").map(decoded);
  if (!(screen in PAGES)) return { screen: "home" };
  // Where the streams were before Events (#273).
  if (screen === "inventory" && named === "whatnot") return { screen: "events", eventsPage: { tab: "whatnot" } };
  const page = PAGES[screen].includes(named) ? named : PAGES[screen][0];
  switch (screen) {
    case "performance":
      return { screen, perfPage: page };
    case "inventory":
      return { screen, tab: page };
    case "events":
      return { screen, eventsPage: { tab: page, showId: /^\d+$/.test(focusText) ? Number(focusText) : null } };
    case "bookkeeping": {
      const focus = page === named && focusText ? (/^\d+$/.test(focusText) ? Number(focusText) : focusText) : undefined;
      return { screen, bk: { tab: page, focus } };
    }
    case "ops":
      return { screen, ops: { ...state.ops, tab: page } };
    case "sabo":
      return { screen, sabo: { tab: page } };
    case "notifs":
      return { screen, nTab: page };
    case "settings":
      return { screen, settingsTab: page };
    default:
      return { screen };
  }
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return "";
  }
}
