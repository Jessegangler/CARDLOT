/**
 * What the business uses (#492): backend/cardlot/services/features.py. A page or button of something that is off isn't
 * shown. This only hides; what a person may do is whoIsIn.ts. Set with the business's details, before any page opens.
 */

export type Feature = "ebay" | "whatnot" | "in_person" | "grading" | "consignment" | "low_value" | "mileage";

/** Everything is on until the business turns it off. */
let off: ReadonlySet<string> = new Set();

export function setFeaturesOff(features: readonly string[] | undefined): void {
  off = new Set(features);
}

export const uses = (feature: Feature): boolean => !off.has(feature);
