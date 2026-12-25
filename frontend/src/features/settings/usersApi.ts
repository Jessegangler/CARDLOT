// Settings › Users and roles, and Settings › Notifications: backend/cardlot/routes/users.py (#146).

import { deleteJson, getJson, postJson, putJson } from "../../lib/apiClient";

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

/** A line that can be ticked, in the words that follow "can". */
export interface PermissionLine {
  permission: string;
  words: string;
}

export interface BusinessRole {
  id: number;
  name: string;
  /** The ready-made role it was made from. */
  started_from: Role;
  permissions: string[];
  available: boolean;
}

export interface Roles {
  permissions: PermissionLine[];
  ready_made: ReadyMadeRole[];
  business_roles: BusinessRole[];
}

export type RoleToSave = Pick<BusinessRole, "name" | "started_from" | "permissions">;

export const loadRoles = () => getJson<Roles>("/api/roles");

export const addRole = (role: RoleToSave) => postJson<BusinessRole>("/api/roles", role);

/** Counts at once for everybody who has it. */
export const saveRole = (id: number, role: RoleToSave) => putJson<BusinessRole>(`/api/roles/${id}`, role);

export const deleteRole = (id: number) => deleteJson(`/api/roles/${id}`);

export const loadUsers = () => getJson<Login[]>("/api/users");

export type RoleGiven = { role: Role } | { business_role_id: number };

/** What is ticked on and off for one person, on top of their role. */
export interface Ticks {
  added: string[];
  removed: string[];
}

/** Everything someone may do: their role with their own ticks. */
export const loadPermissions = (id: number) =>
  getJson<{ permissions: string[] }>(`/api/users/${id}/permissions`).then(({ permissions }) => permissions);

/** Without ``ticks`` they get just the role. */
export const changeRole = (id: number, role: RoleGiven, ticks?: Ticks) =>
  putJson(`/api/users/${id}/permissions`, { ...role, ...ticks });

const SETTINGS = "/api/users/me/notification-settings";

export const loadNoticeKinds = () => getJson<{ kinds: NoticeKind[] }>(SETTINGS);

export const saveNoticeKinds = (kinds: { kind: string; shown: boolean }[]) =>
  putJson<{ kinds: NoticeKind[] }>(SETTINGS, { kinds });
