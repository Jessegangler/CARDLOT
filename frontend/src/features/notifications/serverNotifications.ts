/**
 * Notifications from the server (backend routes/notifications.py), shown in the bell and inbox. Today these are
 * the live bank feed's, backups that fail, and Sabo's news (kinds starting "sabo_", issue 202). The app adds its own, such as a sticky note left for a partner, which
 * are not saved yet.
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
  mileage: "Open the Mileage log",
  calendar: "Open Calendar",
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
  cat: "Bookkeeping" | "Sabo";
  /** Whole days ago: 0 is today. */
  when: number;
  time: string;
  title: string;
  body: string;
  read: boolean;
  link:
    | { screen: "bookkeeping"; books: { tab: string; focus: number | null } }
    | { screen: "settings"; settingsTab: SettingsTab }
    | { screen: "inventory"; tab: string }
    | { screen: "events" }
    | { screen: "ops"; ops: string }
    | { screen: "calendar" }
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
  const fromSabo = (notification.kind ?? "").startsWith("sabo_");
  return {
    id: `server-${notification.id}`,
    serverId: notification.id,
    for: "all",
    icon: fromSabo ? "🤠" : isBackup ? "💾" : "🏦",
    cat: fromSabo ? "Sabo" : "Bookkeeping",
    when,
    time:
      when === 0
        ? created.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
        : created.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    title: notification.title,
    body: notification.body,
    read: notification.read,
    link: linkFor(notification),
    linkLabel: notification.kind === "show_entries" ? "Open Events" : (LINK_LABELS[notification.screen] ?? "Open"),
  };
}

/** Where a notice opens: Backups in Settings, Inventory's card table, Sabo's page, or a Bookkeeping screen. */
function linkFor(notification: ServerNotification): InboxItem["link"] {
  if (notification.screen === "backups") return { screen: "settings", settingsTab: "backups" };
  if (notification.screen === "mileage") return { screen: "ops", ops: "miles" };
  if (notification.kind === "low_value_count") return { screen: "inventory", tab: "low" };
  if (notification.kind === "show_entries") return { screen: "events" };
  if (notification.screen === "inventory") return { screen: "inventory", tab: "db" };
  if (notification.screen === "sabo") return { screen: "sabo", sabo: "home" };
  if (notification.screen === "calendar") return { screen: "calendar" };
  return { screen: "bookkeeping", books: { tab: notification.screen, focus: notification.account_id } };
}

function startOfDay(day: Date): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
}
