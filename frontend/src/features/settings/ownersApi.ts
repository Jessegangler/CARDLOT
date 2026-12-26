// Who owns the business (#429): backend/cardlot/routes/owners.py.

import { deleteJson, getJson, putJson } from "../../lib/apiClient";
import { setOwners, type Owner } from "../../lib/owners";

const OWNERS = "/api/business/owners";

export async function loadOwners(): Promise<Owner[]> {
  const owners = await getJson<Owner[]>(OWNERS);
  setOwners(owners);
  return owners;
}

export interface OwnerChange {
  /** The first day of these shares, or null: since the start of the business. */
  from_day: string | null;
  shares: { owner_id: number; share: number; words: string }[];
}

export interface OwnerShares {
  /** A share is out of this. */
  whole: number;
  /** Shares up to this day can't change any more. */
  closed_through: string | null;
  changes: OwnerChange[];
}

export interface NewShare {
  owner_id: number | null;
  /** For somebody new. */
  name: string;
  share: number;
}

export const loadShares = () => getJson<OwnerShares>(`${OWNERS}/shares`);

export const saveShares = (from_day: string | null, shares: NewShare[]) =>
  putJson<OwnerShares>(`${OWNERS}/shares`, { from_day, shares });

export const removeShares = (from_day: string | null) =>
  deleteJson<OwnerShares>(`${OWNERS}/shares${from_day ? `?from_day=${from_day}` : ""}`);

export async function editOwner(id: number, name: string, user_id: number | null): Promise<void> {
  setOwners(await putJson<Owner[]>(`${OWNERS}/${id}`, { name, user_id }));
}
