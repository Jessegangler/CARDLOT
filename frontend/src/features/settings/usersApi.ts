// Settings › Users and roles, and Settings › Notifications: backend/cardlot/routes/users.py (#146).

import { getJson, patchJson, putJson } from "../../lib/apiClient";

export type Role = "approver" | "partner" | "accountant";

export interface Login {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  /** Their profile picture (#177), or null for the first letter. */
  picture_url?: string | null;
}

export interface NoticeKind {
  kind: string;
  label: string;
  shown: boolean;
  /** A warning nobody may switch off. */
  locked: boolean;
}

export const loadUsers = () => getJson<Login[]>("/api/users");

export const changeRole = (id: number, role: Role) => patchJson<Login>(`/api/users/${id}`, { role });

const SETTINGS = "/api/users/me/notification-settings";

export const loadNoticeKinds = () => getJson<{ kinds: NoticeKind[] }>(SETTINGS);

export const saveNoticeKinds = (kinds: { kind: string; shown: boolean }[]) =>
  putJson<{ kinds: NoticeKind[] }>(SETTINGS, { kinds });
