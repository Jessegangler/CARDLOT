// Settings › Users and roles, and Settings › Notifications: backend/cardlot/routes/users.py (#146).

import { getJson, putJson } from "../../lib/apiClient";

import type { Role } from "../../app/session";

export const ROLE_NAMES: Record<Role, string> = {
  approver: "Approver",
  partner: "Partner",
  manager: "Manager",
  seller: "Seller",
  lister: "Lister",
  helper: "Helper",
  accountant: "Accountant",
};

export interface Login {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  /** The business's own role they have, if any. */
  business_role_id: number | null;
  business_role: string | null;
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

/** ``available``: false while CARDLOT can't give it to anyone yet. */
export interface ReadyMadeRole {
  role: Role;
  permissions: string[];
  available: boolean;
}

export interface BusinessRole {
  id: number;
  name: string;
  permissions: string[];
  available: boolean;
}

export const loadRoles = () => getJson<{ ready_made: ReadyMadeRole[]; business_roles: BusinessRole[] }>("/api/roles");

export const loadUsers = () => getJson<Login[]>("/api/users");

export const changeRole = (id: number, role: { role: Role } | { business_role_id: number }) =>
  putJson(`/api/users/${id}/permissions`, role);

const SETTINGS = "/api/users/me/notification-settings";

export const loadNoticeKinds = () => getJson<{ kinds: NoticeKind[] }>(SETTINGS);

export const saveNoticeKinds = (kinds: { kind: string; shown: boolean }[]) =>
  putJson<{ kinds: NoticeKind[] }>(SETTINGS, { kinds });
