import { describe, expect, it } from "vitest";
import type { OutsideFigures } from "../performance/performanceApi";
import { currentHighlights, IMPRESSION_LINES, impressionText, milestone, type Highlight } from "./outsideNews";

const ready = (figures: OutsideFigures["figures"]): OutsideFigures => ({
  state: "ready",
  error: "",
  figures,
  show_title: "",
  show_date: "",
});
const NOT_CONNECTED: OutsideFigures = { ...ready({}), state: "not_connected" };
const FAILED: OutsideFigures = { ...ready({}), state: "error", error: "TEST" };
const example = (source?: Highlight["source"]): Highlight => ({
  text: `TEST ${source}`,
  date: "",
  up: true,
  down: false,
  source,
});
const EXAMPLES = [example(), example("ebay"), example("whatnot"), example("youtube")];
const texts = (highlights: Highlight[]) => highlights.map((one) => one.text);

describe("home page news from eBay, Whatnot and YouTube", () => {
  it("marks every made-up line as an example until its service is connected", () => {
    const shown = currentHighlights(EXAMPLES, { ebay: NOT_CONNECTED, whatnot: NOT_CONNECTED, youtube: NOT_CONNECTED });
    expect(shown.map((one) => one.example)).toEqual([true, true, true, true]);
  });

  it("writes the news from the real figures", () => {
    const shown = currentHighlights(EXAMPLES, {
      ebay: ready({ impressions: 210000, impressions_before: 290000 }),
      whatnot: ready({ impressions_last_show: 3005, impressions_show_before: 2000 }),
      youtube: ready({ views: 2590 }),
    });
    expect(texts(shown).slice(1)).toEqual([
      "eBay impressions down from 290,000 to 210,000 vs the 30 days before.",
      "Last Whatnot stream: +1,005 impressions vs the stream before.",
      "YouTube channel passed 2,000 views.",
    ]);
    expect(shown[1]).toMatchObject({ up: false, down: true });
    expect(shown.slice(1).some((one) => one.example)).toBe(false);
  });

  it("never shows an example for a connected service that has no news, or that failed", () => {
    const quiet = {
      ebay: ready({ impressions: 1000, impressions_before: 1050 }),
      whatnot: ready({ viewers: null }),
      youtube: ready({ views: 99 }),
    };
    expect(texts(currentHighlights(EXAMPLES, quiet))).toEqual(["TEST undefined"]);
    expect(texts(currentHighlights(EXAMPLES, { ebay: FAILED, whatnot: FAILED, youtube: null }))).toEqual([
      "TEST undefined",
    ]);
  });

  it("finds the last round number that was passed", () => {
    expect([99, 100, 499, 1000, 4999, 5000, 23456].map(milestone)).toEqual([null, 100, 200, 1000, 2000, 5000, 20000]);
  });

  it("writes the impression lines", () => {
    const [ebay, , youtube] = IMPRESSION_LINES;
    expect(impressionText(ebay, NOT_CONNECTED)).toBe("240,000 (example)");
    expect(impressionText(ebay, ready({ impressions_90_days: 0 }))).toBe("0");
    expect(impressionText(ebay, FAILED)).toBe("could not load");
    expect(impressionText(ebay, null)).toBe("…");
    expect(impressionText(youtube, ready({ views: 4567 }))).toBe("4,567 views, all time");
  });
});
