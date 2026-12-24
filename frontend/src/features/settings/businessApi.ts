// Who this CARDLOT belongs to (#428): backend/cardlot/routes/business.py.

import { getJson, putJson } from "../../lib/apiClient";

export interface Business {
  legal_name: string;
  display_name: string;
  address: string;
  phone: string;
  email: string;
}

/** Shown until the owner has typed a name. */
export const NO_NAME = "Your business";

export const loadBusiness = () => getJson<Business>("/api/business");

export const saveBusiness = (details: Business) => putJson<Business>("/api/business", details);
