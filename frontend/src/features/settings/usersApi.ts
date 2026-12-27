// Settings › Users and roles, and Settings › Notifications: backend/cardlot/routes/users.py (#146) and people.py (#581).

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

/** A login with what only someone who adds people sees. */
export interface Person extends Login {
  switched_off: boolean;
  last_sign_in_at: string | null;
  open_todos: number;
  /** The login stops by itself after this day (#435); null: it goes on. */
  last_day?: string | null;
}

export interface Invitation {
  id: number;
  name: string;
  email: string;
  role: Role;
  business_role: string | null;
  /** False when it is too old, or its sender may not give this role any more. */
  works: boolean;
  works_until: string;
  /** The last day of the login it makes, or null. */
  last_day?: string | null;
}

export interface People {
  people: Person[];
  invitations: Invitation[];
  /** "See as" works on this server. */
  can_see_as: boolean;
}

/** ``link`` is there only when CARDLOT couldn't email it, and only this once. */
export interface SentInvitation {
  invitation: Invitation;
  link: string | null;
}

export type RoleGiven = { role: Role } | { business_role_id: number };

/** One line of a role picker: a ready-made role, or the business's own by its number. */
export interface RoleChoice {
  value: string;
  name: string;
  permissions: string[];
  available: boolean;
}

export const givenRole = (value: string): RoleGiven =>
  value in ROLE_NAMES ? { role: value as Role } : { business_role_id: Number(value) };

export const shownName = (login: Login) => login.display_name || login.username;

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

export const loadPeople = () => getJson<People>("/api/people");

/** ``lastDay``: "" for a login that goes on. */
export const invite = (name: string, email: string, role: RoleGiven, lastDay: string) =>
  postJson<SentInvitation>("/api/people/invitations", { name, email, ...role, last_day: lastDay || null });

export const setLastDay = (id: number, lastDay: string) =>
  putJson(`/api/people/${id}/last-day`, { last_day: lastDay || null });

export const sendInvitationAgain = (id: number) =>
  postJson<SentInvitation>(`/api/people/invitations/${id}/send-again`, {});

export const cancelInvitation = (id: number) => deleteJson(`/api/people/invitations/${id}`);

/** ``todosTo``: who gets their open to-dos, or null to leave them. */
export const switchOff = (id: number, todosTo: number | null) =>
  postJson(`/api/people/${id}/switch-off`, { todos_to: todosTo });

export const switchOn = (id: number) => postJson(`/api/people/${id}/switch-on`, {});

export const handOver = (id: number) => postJson(`/api/people/${id}/hand-over`, {});

const SETTINGS = "/api/users/me/notification-settings";

export const loadNoticeKinds = () => getJson<{ kinds: NoticeKind[] }>(SETTINGS);

export const saveNoticeKinds = (kinds: { kind: string; shown: boolean }[]) =>
  putJson<{ kinds: NoticeKind[] }>(SETTINGS, { kinds });
