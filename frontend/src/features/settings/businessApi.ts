// Who this CARDLOT belongs to (#428): backend/cardlot/routes/business.py.

import { setKindsSold, type CardKind } from "../inventory/cards/kinds";
import { setSportChoices, type SportChoices } from "../inventory/cards/cardEditLogic";
import { setFirstMonth } from "../../lib/businessYear";
import { setMainColor } from "../../lib/mainColor";
import { setPlaces, type SellingPlace } from "../../lib/places";
import { setPriceGroups } from "../../lib/priceGroups";
import { setFeaturesOff } from "../../lib/features";
import { setFilesAsCorporation } from "../../lib/filesTaxes";
import { setCollectsSalesTax } from "../../lib/salesTax";
import { setUsualFees, type UsualFee } from "../../lib/usualFees";
import { setPaymentAccounts, type PaymentAccount } from "../../lib/moneyAccounts";
import { deleteJson, fetchBlob, getJson, patchJson, postJson, putForm, putJson } from "../../lib/apiClient";

export interface TaxChange {
  from_day: string;
  treatment: string;
}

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
  /** What the sport pick lists offer. */
  sports?: SportChoices;
  /** The kinds of card it sells (#436). */
  kinds?: string[];
  /** Where each price group ends, in cents, lowest first. */
  price_group_tops?: number[];
  /** A key of MAIN_COLORS in lib/mainColor.ts. */
  main_color?: string;
  /** What the business is, and how it files its federal taxes: two answers (#429). "" until answered. */
  legal_structure?: string;
  tax_treatment?: string;
  /** Why those can't change any more; "" while they can. "Not sure" can always get an answer. */
  type_fixed_because?: string;
  /** It files its taxes another way from these days on, oldest first (#514). */
  tax_changes?: TaxChange[];
  /** Today: what an owner takes out isn't their pay. */
  files_as_corporation?: boolean;
  /** Changes with every new logo; "" for none. */
  logo_name?: string;
  /** What the business doesn't use (#492). */
  features_off?: string[];
  /** False: it collects no sales tax anywhere, so no screen mentions it (#431). */
  collects_sales_tax?: boolean;
  /** To pay with or be paid into, beside bank, cash, PayPal and Venmo (#432). */
  payment_accounts?: PaymentAccount[];
  /** Its own places to sell (#493). */
  places?: SellingPlace[];
  /** By way to pay: what it usually keeps (#493). */
  usual_fees?: Record<string, UsualFee>;
}

/** Shown until the owner has typed a name. */
export const NO_NAME = "Your business";

/** What every screen follows without asking again. */
function keep(business: Business): Business {
  setFirstMonth(business.first_month);
  setPriceGroups(business.price_group_tops);
  setMainColor(business.main_color);
  setFeaturesOff(business.features_off);
  setSportChoices(business.sports);
  setKindsSold(business.kinds);
  setCollectsSalesTax(business.collects_sales_tax);
  setPaymentAccounts(business.payment_accounts);
  setPlaces(business.places);
  // A place to sell fills in its fee the way PayPal does, under its own channel.
  const ofPlaces = (business.places ?? []).map((place) => [place.channel, place.fee]);
  setUsualFees({ ...business.usual_fees, ...Object.fromEntries(ofPlaces) });
  setFilesAsCorporation(business.files_as_corporation);
  return business;
}

export const loadBusiness = () => getJson<Business>("/api/business").then(keep);

/** After the chart of accounts changed, so the forms offer the new account too. The change itself is saved: a failure
 * here only means they offer it after the next start. */
export const refreshPaymentAccounts = () => void loadBusiness().catch(() => undefined);

export const saveBusiness = (details: Business) => putJson<Business>("/api/business", details).then(keep);

/** The whole list. A fee of nothing takes it off. */
export const saveUsualFees = (fees: Record<string, UsualFee>) =>
  putJson<Business>("/api/business/usual-fees", fees).then(keep);
export const saveTaxChange = ({ from_day, treatment }: TaxChange) =>
  putJson<Business>(`/api/business/tax-changes/${from_day}`, { treatment }).then(keep);

export const removeTaxChange = (day: string) => deleteJson<Business>(`/api/business/tax-changes/${day}`).then(keep);

const PLACES = "/api/business/selling-places";

export type PlaceDetails = Pick<SellingPlace, "name" | "payment_method" | "collects_tax" | "fee">;

/** A new place to sell, or with its id a change to one. */
export const savePlace = (id: number | null, details: PlaceDetails) =>
  (id === null ? postJson<Business>(PLACES, details) : putJson<Business>(`${PLACES}/${id}`, details)).then(keep);

export const showPlace = (id: number, on: boolean) => putJson<Business>(`${PLACES}/${id}/on`, { on }).then(keep);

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

/** Something the business can say it doesn't use. */
export interface FeatureSwitch {
  key: string;
  name: string;
  on: boolean;
  /** What isn't finished there, such as "12 cards are listed". */
  still_open: string[];
}

const FEATURES = "/api/business/features";

export const loadFeatures = () => getJson<FeatureSwitch[]>(FEATURES);

export async function switchFeature(key: string, on: boolean): Promise<FeatureSwitch[]> {
  const features = await putJson<FeatureSwitch[]>(`${FEATURES}/${key}`, { on });
  setFeaturesOff(features.filter((feature) => !feature.on).map((feature) => feature.key));
  return features;
}

/** Where a card goes after showings on Whatnot with no bids. */
export interface BundleBox {
  name: string;
  /** 0: no card goes into a box. */
  after_showings: number;
}

const BUNDLE_BOX = "/api/business/bundle-box";

export const loadBundleBox = () => getJson<BundleBox>(BUNDLE_BOX);

export const saveBundleBox = (box: BundleBox) => putJson<BundleBox>(BUNDLE_BOX, box);

const LISTING_TEXT = "/api/business/ebay-listing-text";

/** The text under every new eBay listing. */
export const loadListingText = () => getJson<{ text: string }>(LISTING_TEXT);

export const saveListingText = (text: string) => putJson<{ text: string }>(LISTING_TEXT, { text });

export const saveSports = (choices: SportChoices) =>
  putJson<SportChoices>("/api/business/sports", choices).then(setSportChoices);
export const saveKinds = (kinds: CardKind[]) => putJson<string[]>("/api/business/kinds", kinds).then(setKindsSold);
export const savePriceGroups = (tops: number[]) =>
  putJson<number[]>("/api/business/price-groups", tops).then(setPriceGroups);

/** A folder for company papers. */
export interface Folder {
  name: string;
  hidden: boolean;
  /** The accountant's folders, which stay as they are. */
  fixed: boolean;
}

const FOLDERS = "/api/business/folders";

export const loadFolders = () => getJson<Folder[]>(FOLDERS);

export const addFolder = (name: string) => postJson<Folder[]>(FOLDERS, { name });

export const changeFolder = (name: string, change: { new_name?: string; hidden?: boolean }) =>
  patchJson<Folder[]>(FOLDERS, { name, ...change });

export const saveMainColor = (color: string) =>
  putJson<{ color: string }>("/api/business/main-color", { color }).then((saved) => setMainColor(saved.color));
