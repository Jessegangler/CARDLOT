// What a business can be, and where its clock is: for Settings › My business and the first start (#441).

export const ZONES: [string, string][] = [
  ["eastern", "Eastern"],
  ["central", "Central"],
  ["mountain", "Mountain"],
  ["arizona", "Arizona (no daylight time)"],
  ["pacific", "Pacific"],
  ["alaska", "Alaska"],
  ["hawaii", "Hawaii"],
];

/** LEGAL_STRUCTURES in backend services/business.py. */
export const STRUCTURES: [string, string][] = [
  ["individual", "I sell as myself, without an LLC"],
  ["llc", "LLC"],
  ["partnership", "Partnership without an LLC"],
  ["corporation", "Corporation"],
  ["other", "Something else"],
  ["not_sure", "I'm not sure"],
];

const STATES_BY_ZONE: Record<string, string> = {
  central: "AL AR IA IL KS LA MN MO MS ND NE OK SD TN TX WI",
  mountain: "CO ID MT NM UT WY",
  arizona: "AZ",
  pacific: "CA NV OR WA",
  alaska: "AK",
  hawaii: "HI",
};

/** The clock most of the state goes by. Some states have two, so the person can pick another. */
export const zoneOf = (state: string): string =>
  Object.keys(STATES_BY_ZONE).find((zone) => STATES_BY_ZONE[zone].split(" ").includes(state)) ?? "eastern";
