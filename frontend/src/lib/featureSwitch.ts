// Turning on and off what the business uses (#492): Settings, My business, and "We don't use this" on a note (#440).

import { getJson, putJson } from "./apiClient";
import { setFeaturesOff } from "./features";

/** Something the business can say it doesn't use. */
export interface FeatureSwitch {
  key: string;
  name: string;
  on: boolean;
  /** What isn't finished there, such as "12 cards are listed". */
  still_open: string[];
}

const FEATURES = "/api/business/features";
/** Tells the app to draw itself again (app/useAppLogic.ts), because a menu or a note may be gone now. */
export const USES_CHANGED = "cardlot:uses";

export const loadFeatures = () => getJson<FeatureSwitch[]>(FEATURES);

export async function switchFeature(key: string, on: boolean): Promise<FeatureSwitch[]> {
  const features = await putJson<FeatureSwitch[]>(`${FEATURES}/${key}`, { on });
  setFeaturesOff(features.filter((feature) => !feature.on).map((feature) => feature.key));
  window.dispatchEvent(new Event(USES_CHANGED));
  return features;
}
