// What is on Home, on the server (#439): backend/cardlot/routes/home_layout.py.

import { deleteJson, getJson, putJson } from "../../lib/apiClient";
import type { HomeLayout } from "./homeBoxes";

export interface HomeSettings {
  layout: HomeLayout;
  /** They changed it themselves. */
  is_own: boolean;
  /** The owner doesn't let their role change it. */
  is_locked: boolean;
}

export interface RoleHome {
  /** A ready-made role, or the number of one of the business's own. */
  role: string;
  layout: HomeLayout;
  is_locked: boolean;
}

export const loadHomeSettings = () => getJson<HomeSettings>("/api/home");
export const saveHome = (layout: HomeLayout) => putJson<HomeSettings>("/api/home", layout);
export const resetHome = () => deleteJson<HomeSettings>("/api/home");

export const loadRoleHomes = () => getJson<RoleHome[]>("/api/home/roles");
export const saveRoleHome = ({ role, layout, is_locked }: RoleHome) =>
  putJson<RoleHome[]>(`/api/home/roles/${role}`, { layout, is_locked });
export const resetRoleHome = (role: string) => deleteJson<RoleHome[]>(`/api/home/roles/${role}`);
