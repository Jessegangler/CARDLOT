// Anything a person enters is saved in the database or as a file on the server, never only in the browser (#256):
// then every backup has it by itself. This fails when code keeps something in the browser in a file that isn't on
// the list below, and each entry on the list says why it is fine there.

import { describe, expect, it } from "vitest";

const ALLOWED: Record<string, string> = {
  "src/app/appLogic.js": "each person's colour theme on this screen: a look, not business data",
  "src/features/development/startOver.ts":
    "keeps nothing: it only forgets what the others keep, when the practice copy is cleared (#475)",
  "src/features/performance/recap/watched.ts": "which recaps a person has already watched on this screen",
  "src/features/performance/periodGoals.ts":
    "only reads an older browser copy of the goals once, to bring it to the server (#262)",
  "src/features/inventory/whatnot/whatnotLogic.ts":
    "only reads an older browser copy of a Whatnot plan or its marks once, to bring them to the server (#220, #262)",
  "src/features/inventory/showMode/showModeLogic.ts": "which card show this screen has open, and its device id (#220)",
  "src/features/events/entries.ts":
    "a sale or buy at a card show still being typed, kept while the signal is gone until it can be saved, and this device's id (#233)",
  "src/features/operations/mileage/MileageLog.tsx":
    "legs kept in this browser before the log was on the server (#76), read once to bring them over",
  "src/features/firstStart/firstStartApi.ts":
    "answers on the first pages that are still being typed, until Next saves them on the server (#441)",
  "src/lib/lookingAround.ts": "whether this tab shows the made-up business (#441)",
  "src/lib/version.ts": "which version of CARDLOT this tab already opened itself again for (#445)",
};

const sources = import.meta.glob(["/src/**/*.{ts,tsx,js}", "!/src/**/*.test.{ts,tsx}"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("what is kept only in the browser (#256)", () => {
  it("is only in files on the list, each with its reason", () => {
    const using = Object.entries(sources)
      .filter(([, text]) => /\b(localStorage|sessionStorage|indexedDB)\b/.test(text))
      .map(([path]) => path.replace(/^\//, ""))
      .sort();
    expect(using.filter((path) => !(path in ALLOWED))).toEqual([]);
  });

  it("reads the code it checks", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
  });
});
