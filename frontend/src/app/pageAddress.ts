// The open page as an address (#/inventory/db), so refresh stays on it and the browser's back button goes to the page
// before. Only the page is in it: what was typed or filtered there, and any open window, is not.

import { SCREEN_TITLES } from "../features/bookkeeping/navigation";

/** The parts of the app's state (appLogic.js) that say which page is open. */
export interface PageState {
  screen: string;
  tab: string;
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
  performance: ["overview", "profit", "best", "fees", "channels", "lots", "marketing", "goals"],
  inventory: ["dash", "db", "an", "lots", "grading", "whatnot", "low", "sales", "returns"],
  bookkeeping: Object.keys(SCREEN_TITLES),
  ops: ["miles", "docs", "history"],
  sabo: ["home", "sell", "deals", "buy", "ops", "wn"],
  notifs: ["inbox", "history"],
  settings: ["notifications", "account", "users", "backups"],
};

function openPage(state: PageState): string | undefined {
  switch (state.screen) {
    case "performance":
      return state.perfPage;
    case "inventory":
      return state.tab;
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

/** The address of the open page, or null before the app is open (starting, or the sign-in screen). */
export function addressOf(state: PageState): string | null {
  if (!(state.screen in PAGES)) return null;
  if (state.screen === "home") return "#/";
  const focus = state.screen === "bookkeeping" ? state.bk.focus : null;
  const parts = [state.screen, openPage(state), focus].filter((part) => part !== undefined && part !== null);
  return `#/${parts.map((part) => encodeURIComponent(part as string | number)).join("/")}`;
}

/** What to change in the state to open the page an address names. An address nobody knows opens Home. */
export function pageAt(address: string, state: PageState): Partial<PageState> {
  const [screen, named, focusText] = address.replace(/^#\/?/, "").split("/").map(decoded);
  if (!(screen in PAGES)) return { screen: "home" };
  const page = PAGES[screen].includes(named) ? named : PAGES[screen][0];
  switch (screen) {
    case "performance":
      return { screen, perfPage: page };
    case "inventory":
      return { screen, tab: page };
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
