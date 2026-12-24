// Who this CARDLOT belongs to (#428): backend/cardlot/routes/business.py.

import { deleteJson, fetchBlob, getJson, putForm, putJson } from "../../lib/apiClient";

export interface Business {
  legal_name: string;
  display_name: string;
  address: string;
  phone: string;
  email: string;
  /** A key of ZONES in backend/cardlot/us_time.py; "" counts as Eastern. */
  time_zone?: string;
  /** Letters in front of card numbers; "" counts as CL. */
  serial_prefix?: string;
  /** Changes with every new logo; "" for none. */
  logo_name?: string;
}

/** Shown until the owner has typed a name. */
export const NO_NAME = "Your business";

export const loadBusiness = () => getJson<Business>("/api/business");

export const saveBusiness = (details: Business) => putJson<Business>("/api/business", details);

export const loadLogo = () => fetchBlob("/api/business/logo");

export function saveLogo(file: File) {
  const form = new FormData();
  form.append("file", file);
  return putForm<Business>("/api/business/logo", form);
}

export const removeLogo = () => deleteJson<Business>("/api/business/logo");
