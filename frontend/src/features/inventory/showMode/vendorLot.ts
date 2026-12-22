/** Everything from one vendor at a show is one purchase, so several cards are a lot, and later ones go in it. */

import { newLotFor } from "../purchase/purchaseApi";
import { buysFrom, vendorName } from "./buyLogic";
import type { OpenShow, ShowBuy } from "./showModeLogic";

export interface VendorLot {
  /** As it was spelled the first time. */
  vendor: string;
  /** "" for a single card, and when nobody typed who it was. */
  lot: string;
  /** The cards that came from the vendor before there was a lot. They still have to go in it. */
  loose: ShowBuy["cards"];
}

export async function vendorLot(show: OpenShow, typed: string, count: number): Promise<VendorLot> {
  if (!typed.trim()) return { vendor: "", lot: "", loose: [] };
  const earlier = buysFrom(show, typed);
  const vendor = earlier[0]?.vendor ?? typed.trim();
  const cardCount = earlier.reduce((sum, one) => sum + one.cards.length, count);
  const lot = earlier.find((one) => one.lot)?.lot ?? (await newLotFor(vendor, cardCount));
  return { vendor, lot, loose: lot ? earlier.filter((one) => !one.lot).flatMap((one) => one.cards) : [] };
}

/** The lot of a buy or trade that is being corrected: the one it has, unless it was from someone else after all. */
export async function lotAfterChange(show: OpenShow, old: ShowBuy, typed: string, count: number): Promise<VendorLot> {
  const same = typed.trim().toLowerCase() === vendorName(old).toLowerCase();
  if (same && (old.lot || count <= Math.max(old.cards.length, 1)))
    return { vendor: vendorName(old), lot: old.lot, loose: [] };
  const others = { ...show, buys: show.buys.filter((buy) => buy.client_id !== old.client_id) };
  return vendorLot(others, typed, count);
}
