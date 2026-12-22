/**
 * Notifications from the server (backend routes/notifications.py), shown in the bell and inbox. Today these are
 * the live bank feed's. The app adds its own, such as a sticky note left for a partner, which are not saved yet.
 */

import { getJson, postJson } from "../../lib/apiClient";
import { serverTime } from "../../lib/serverTime";

const NOTIFICATIONS = "/api/notifications";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface ServerNotification {
  id: number;
  created_at: string;
  title: string;
  body: string;
  screen: "reconcile" | "bank-accounts";
  account_id: number;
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
  link: { screen: "bookkeeping"; books: { tab: string; focus: number } };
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
  return {
    id: `server-${notification.id}`,
    serverId: notification.id,
    for: "all",
    icon: "🏦",
    cat: "Bookkeeping",
    when,
    time:
      when === 0
        ? created.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
        : created.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    title: notification.title,
    body: notification.body,
    read: notification.read,
    link: { screen: "bookkeeping", books: { tab: notification.screen, focus: notification.account_id } },
    linkLabel: notification.screen === "reconcile" ? "Open Reconcile" : "Open Bank accounts",
  };
}

function startOfDay(day: Date): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
}
