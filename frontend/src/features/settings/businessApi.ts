// Who this CARDLOT belongs to (#428): backend/cardlot/routes/business.py.

import { setFirstMonth } from "../../lib/businessYear";
import { deleteJson, fetchBlob, getJson, putForm, putJson } from "../../lib/apiClient";

export interface Business {
  legal_name: string;
  display_name: string;
  address: string;
  phone: string;
  email: string;
  /** Where the business is, as two letters; "" until picked. */
  state?: string;
  /** A key of ZONES in backend/cardlot/us_time.py; "" counts as Eastern. */
  time_zone?: string;
  /** Letters in front of card numbers; "" counts as CL. */
  serial_prefix?: string;
  /** The month the business year starts in, 1 to 12. */
  first_month?: number;
  /** Why the first month can't change any more; "" while it can. */
  first_month_fixed_because?: string;
  /** The account the business banks in; 0 while the books have none. */
  bank_account_id?: number;
  bank_choices?: { id: number; name: string }[];
  /** Why the bank account can't change any more; "" while it can. */
  bank_fixed_because?: string;
  /** Changes with every new logo; "" for none. */
  logo_name?: string;
}

/** Shown until the owner has typed a name. */
export const NO_NAME = "Your business";

function keepFirstMonth(business: Business): Business {
  setFirstMonth(business.first_month);
  return business;
}

export const loadBusiness = () => getJson<Business>("/api/business").then(keepFirstMonth);

export const saveBusiness = (details: Business) => putJson<Business>("/api/business", details).then(keepFirstMonth);

export const loadLogo = () => fetchBlob("/api/business/logo");

export function saveLogo(file: File) {
  const form = new FormData();
  form.append("file", file);
  return putForm<Business>("/api/business/logo", form);
}

export const removeLogo = () => deleteJson<Business>("/api/business/logo");

/** A shortcut on Home, under "Up next". */
export interface HomeLink {
  title: string;
  url: string;
  /** The small line under the name; may be "". */
  note: string;
}

const HOME_LINKS = "/api/business/home-links";

export const loadHomeLinks = () => getJson<HomeLink[]>(HOME_LINKS);

export const saveHomeLinks = (links: HomeLink[]) => putJson<HomeLink[]>(HOME_LINKS, links);
