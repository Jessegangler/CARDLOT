/**
 * The business's own places to sell, beside eBay, Whatnot, direct and in person (#493), such as its own website. Set
 * with the business's details, before any page opens.
 */

import type { UsualFee } from "./usualFees";

/** What a sale there is saved with, where the others have "ebay" or "direct". */
export type PlaceChannel = `place:${number}`;

export interface SellingPlace {
  id: number;
  channel: PlaceChannel;
  name: string;
  /** False: taken off the list. Its past sales stay. */
  active: boolean;
  /** The account it pays into, as a way to pay. Empty for someone who may not see how the business is paid. */
  payment_method: string;
  /** It collects the sales tax and pays it to the state itself. */
  collects_tax: boolean;
  fee: UsualFee;
}

let places: readonly SellingPlace[] = [];

export function setPlaces(all: readonly SellingPlace[] | undefined): void {
  places = all ?? [];
}

export const allPlaces = (): readonly SellingPlace[] => places;

export const placesToSell = (): SellingPlace[] => places.filter((place) => place.active);

/** The place with this channel, or undefined for eBay, direct and the others. */
export const placeOf = (channel: string): SellingPlace | undefined => places.find((place) => place.channel === channel);

export const isPlace = (channel: string): channel is PlaceChannel => channel.startsWith("place:");
