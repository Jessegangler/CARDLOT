/**
 * Notifications from the server (backend routes/notifications.py), shown in the bell and inbox. Today these are
 * the live bank feed's, and backups that fail. The app adds its own, such as a sticky note left for a partner, which
 * are not saved yet.
 */

import { getJson, postJson } from "../../lib/apiClient";
import { serverTime } from "../../lib/serverTime";
import type { SettingsTab } from "../settings/SettingsView";

const NOTIFICATIONS = "/api/notifications";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const LINK_LABELS = { reconcile: "Open Reconcile", "bank-accounts": "Open Bank accounts", backups: "Open Backups" };

interface ServerNotification {
  id: number;
  created_at: string;
  title: string;
  body: string;
  screen: "reconcile" | "bank-accounts" | "backups";
  /** The account the bookkeeping screen opens on. Backups have none. */
  account_id: number | null;
  read: boolean;
}

/** The shape the bell and inbox render (see initialState.js). `serverId` marks the ones to save on the server. */
export interface InboxItem {
  id: string;
  serverId: number;
  for: "all";
  icon: string;
  cat: "Bookkeeping";
  /** Whole days ago: 0 is today. */
  when: number;
  time: string;
  title: string;
  body: string;
  read: boolean;
  link:
    | { screen: "bookkeeping"; books: { tab: string; focus: number | null } }
    | { screen: "settings"; settingsTab: SettingsTab };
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
  return {
    id: `server-${notification.id}`,
    serverId: notification.id,
    for: "all",
    icon: isBackup ? "💾" : "🏦",
    cat: "Bookkeeping",
    when,
    time:
      when === 0
        ? created.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
        : created.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    title: notification.title,
    body: notification.body,
    read: notification.read,
    link: isBackup
      ? { screen: "settings", settingsTab: "backups" }
      : { screen: "bookkeeping", books: { tab: notification.screen, focus: notification.account_id } },
    linkLabel: LINK_LABELS[notification.screen],
  };
}

function startOfDay(day: Date): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
}
