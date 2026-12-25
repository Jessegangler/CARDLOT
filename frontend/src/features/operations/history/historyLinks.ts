/**
 * Where each kind of business event opens in the app, shared by Home's "This week" slideshow and Operations ›
 * History. A link uses the same shape as a notification's link: the screen, plus the tab or card to open there.
 */

export interface AppLink {
  screen: string;
  /** Inventory tab: dash, db (the card database), lots, grading, sales, low. */
  tab?: string;
  /** Operations tab: docs, miles, history. */
  ops?: string;
  /** Events: a tab, or a card show's own page. */
  events?: { tab: string; showId?: number };
  /** Bookkeeping screen to open. */
  books?: { tab: string };
  /** A card's serial, opened in the card database. */
  card?: string;
}

export interface AreaInfo {
  icon: string;
  link: AppLink;
  /** What the "Open" button says. */
  opens: string;
}

/** By the area an event is filed under (the History "Type"). */
export const AREAS: Record<string, AreaInfo> = {
  Purchases: { icon: "🛒", link: { screen: "inventory", tab: "lots" }, opens: "Lots" },
  Listings: { icon: "🏷️", link: { screen: "inventory", tab: "db" }, opens: "Inventory" },
  Sales: { icon: "💰", link: { screen: "inventory", tab: "db" }, opens: "Inventory" },
  Shipping: { icon: "📦", link: { screen: "inventory", tab: "sales" }, opens: "Sales" },
  Inventory: { icon: "🗃️", link: { screen: "inventory", tab: "db" }, opens: "Inventory" },
  Bookkeeping: { icon: "🧾", link: { screen: "bookkeeping", books: { tab: "home" } }, opens: "Bookkeeping" },
  Mileage: { icon: "🚗", link: { screen: "ops", ops: "miles" }, opens: "Mileage log" },
  Documents: { icon: "📁", link: { screen: "ops", ops: "docs" }, opens: "Documents" },
  Tasks: { icon: "✅", link: { screen: "home" }, opens: "Home" },
  Calendar: { icon: "📅", link: { screen: "calendar" }, opens: "Calendar" },
  Performance: { icon: "📈", link: { screen: "performance" }, opens: "Performance" },
  Notifications: { icon: "🔔", link: { screen: "notifs" }, opens: "Notifications" },
  System: { icon: "⚙️", link: { screen: "home" }, opens: "Home" },
};

/** The areas the server files events under (backend/cardlot/services/history.py). */
export const HISTORY_AREAS = [
  "Purchases",
  "Listings",
  "Sales",
  "Bookkeeping",
  "Inventory",
  "Mileage",
  "Documents",
  "Performance",
  "Shipping",
  "Tasks",
  "System",
];
const OTHER: AreaInfo = { icon: "•", link: { screen: "home" }, opens: "Home" };

export function areaInfo(area: string): AreaInfo {
  return AREAS[area] ?? OTHER;
}

/** The link for an event: its area's page, and in the card database the card itself when the event names one
 * (a serial like CL-000451). Shipping always opens the Sales tab, and what was done to a card show opens that show. */
export function linkFor(area: string, text: string, cardShowId?: number | null): AppLink {
  if (cardShowId) return { screen: "events", events: { tab: "shows", showId: cardShowId } };
  const base = areaInfo(area).link;
  const serial = /\b[A-Z]{1,5}-\d{6}\b/.exec(text)?.[0];
  return serial && base.tab === "db" ? { ...base, card: serial } : base;
}
