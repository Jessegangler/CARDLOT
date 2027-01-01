/**
 * Notifications from the server (backend routes/notifications.py), shown in the bell and inbox. Today these are
 * the live bank feed's, backups that fail, Sabo's news (kinds starting "sabo_", issue 202), calendar reminders, and
 * Home's sticky notes and overdue to-dos (#149). The server sends each person only the ones meant for them.
 */

import { getJson, postJson } from "../../lib/apiClient";
import { serverTime } from "../../lib/serverTime";
import type { SettingsTab } from "../settings/SettingsView";

const NOTIFICATIONS = "/api/notifications";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const LINK_LABELS: Record<string, string> = {
  reconcile: "Open Reconcile",
  "bank-accounts": "Open Bank accounts",
  backups: "Open Backups",
  payouts: "Open Payouts",
  month: "Open Month-end close",
  journals: "Open Bookkeeping",
  inventory: "Open Inventory",
  sabo: "Open Sabo",
  returns: "Open Returns and lost cards",
  calendar: "Open Calendar",
  home: "Open Home",
  mileage: "Open the Mileage log",
  documents: "Open Documents",
  connections: "Open Connections",
};

interface ServerNotification {
  id: number;
  created_at: string;
  title: string;
  body: string;
  /** A Bookkeeping screen, "backups", or for Sabo's news also "inventory" or "sabo". */
  screen: string;
  /** The account the bookkeeping screen opens on. Backups have none. */
  account_id: number | null;
  read: boolean;
  /** Its kind, as Settings › Notifications lists them; "" for old notices. */
  kind?: string;
}

/** The shape the bell and inbox render (see initialState.js). `serverId` marks the ones to save on the server. */
export interface InboxItem {
  id: string;
  serverId: number;
  for: "all";
  icon: string;
  cat: "Bookkeeping" | "Sabo" | "Tasks";
  /** Whole days ago: 0 is today. */
  when: number;
  time: string;
  title: string;
  body: string;
  read: boolean;
  link:
    | { screen: "bookkeeping"; books: { tab: string; focus: number | null } }
    | { screen: "settings"; settingsTab: SettingsTab }
    | { screen: "inventory"; tab: string; watch?: string }
    | { screen: "events" }
    | { screen: "calendar" }
    | { screen: "home" }
    | { screen: "ops"; ops: string }
    | { screen: "sabo"; sabo: string };
  linkLabel: string;
}

export async function loadServerNotifications(): Promise<InboxItem[]> {
  const now = new Date();
  return (await getJson<ServerNotification[]>(NOTIFICATIONS)).map((notification) => toInboxItem(notification, now));
}

export function saveRead(serverIds: number[], read: boolean): Promise<unknown> {
  return postJson(`${NOTIFICATIONS}/read`, { notification_ids: serverIds, read });
}

function toInboxItem(notification: ServerNotification, now: Date): InboxItem {
  const created = serverTime(notification.created_at);
  const when = Math.round((startOfDay(now) - startOfDay(created)) / MS_PER_DAY);
  const isBackup = notification.screen === "backups";
  // A listing CARDLOT couldn't end on eBay is Sabo's news too: it opens Sabo's page.
  const fromSabo =
    (notification.kind ?? "").startsWith("sabo_") ||
    ["ebay_listing_not_ended", "ebay_auction_unsold", "ebay_sold", "ebay_sold_twice", "ebay_not_received"].includes(
      notification.kind ?? "",
    );
  const isPaper = notification.screen === "documents";
  const fromHome = notification.screen === "home";
  const isConnection = notification.screen === "connections";
  return {
    id: `server-${notification.id}`,
    serverId: notification.id,
    for: "all",
    icon: fromHome ? "📝" : fromSabo ? "🤠" : isBackup ? "💾" : isPaper ? "📄" : isConnection ? "🔌" : "🏦",
    cat: fromHome || isPaper || isConnection ? "Tasks" : fromSabo ? "Sabo" : "Bookkeeping",
    when,
    time:
      when === 0
        ? created.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
        : created.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    title: notification.title,
    body: notification.body,
    read: notification.read,
    link: linkFor(notification),
    linkLabel:
      notification.kind === "show_entries" ? "Open Events" : (LINK_LABELS[notification.screen.split(":")[0]] ?? "Open"),
  };
}

/** Where a notice opens: Backups in Settings, Inventory's card table, Sabo's page, or a Bookkeeping screen. */
function linkFor(notification: ServerNotification): InboxItem["link"] {
  if (notification.screen === "backups") return { screen: "settings", settingsTab: "backups" };
  if (notification.screen === "connections") return { screen: "settings", settingsTab: "connections" };
  if (notification.screen === "mileage") return { screen: "ops", ops: "miles" };
  if (notification.screen === "documents") return { screen: "ops", ops: "docs" };
  if (notification.kind === "low_value_count") return { screen: "inventory", tab: "low" };
  if (notification.kind === "show_entries") return { screen: "events" };
  if (notification.kind === "ebay_not_received") return { screen: "inventory", tab: "returns" };
  const [screen, page] = notification.screen.split(":");
  if (screen === "inventory") return { screen: "inventory", tab: "db", ...(page ? { watch: page } : {}) };
  if (notification.kind === "ebay_listing_not_ended") return { screen: "sabo", sabo: "ops" };
  if (screen === "sabo") return { screen: "sabo", sabo: page ?? "home" };
  if (notification.screen === "calendar") return { screen: "calendar" };
  if (notification.screen === "home") return { screen: "home" };
  return { screen: "bookkeeping", books: { tab: notification.screen, focus: notification.account_id } };
}

function startOfDay(day: Date): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
}
