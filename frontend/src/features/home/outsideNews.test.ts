import { describe, expect, it } from "vitest";
import type { OutsideFigures } from "../performance/performanceApi";
import { IMPRESSION_LINES, impressionText, milestone, notConnected, outsideHighlights } from "./outsideNews";

const ready = (figures: OutsideFigures["figures"]): OutsideFigures => ({
  state: "ready",
  error: "",
  figures,
  show_title: "",
  show_date: "",
});
const NOT_CONNECTED: OutsideFigures = { ...ready({}), state: "not_connected" };
const FAILED: OutsideFigures = { ...ready({}), state: "error", error: "TEST" };
const texts = (now: Parameters<typeof outsideHighlights>[0]) => outsideHighlights(now).map((one) => one.text);

describe("home page news from eBay, Whatnot and YouTube", () => {
  it("names what is not connected instead of making news up", () => {
    const now = { ebay: NOT_CONNECTED, whatnot: ready({}), youtube: NOT_CONNECTED };
    expect(texts(now)).toEqual([]);
    expect(notConnected(now)).toEqual({
      names: "eBay and YouTube",
      connection: "Jesse's eBay sign-in and a YouTube API key",
    });
    expect(notConnected({ ebay: FAILED, whatnot: ready({}), youtube: null })).toBeNull();
  });

  it("writes the news from the real figures", () => {
    const now = {
      ebay: ready({ impressions: 210000, impressions_before: 290000 }),
      whatnot: ready({ impressions_last_show: 3005, impressions_show_before: 2000 }),
      youtube: ready({ views: 2590 }),
    };
    expect(texts(now)).toEqual([
      "eBay impressions down from 290,000 to 210,000 vs the 30 days before.",
      "Last Whatnot stream: +1,005 impressions vs the stream before.",
      "YouTube channel passed 2,000 views.",
    ]);
    expect(outsideHighlights(now)[0]).toMatchObject({ up: false, down: true });
  });

  it("says nothing for a connected service that has no news, or that failed", () => {
    const quiet = {
      ebay: ready({ impressions: 1000, impressions_before: 1050 }),
      whatnot: ready({ viewers: null }),
      youtube: ready({ views: 99 }),
    };
    expect(texts(quiet)).toEqual([]);
    expect(texts({ ebay: FAILED, whatnot: FAILED, youtube: null })).toEqual([]);
  });

  it("finds the last round number that was passed", () => {
    expect([99, 100, 499, 1000, 4999, 5000, 23456].map(milestone)).toEqual([null, 100, 200, 1000, 2000, 5000, 20000]);
  });

  it("writes the impression lines", () => {
    const [ebay, , youtube] = IMPRESSION_LINES;
    expect(impressionText(ebay, ready({ impressions_90_days: 0 }))).toBe("0, last 90 days");
    expect(impressionText(ebay, FAILED)).toBe("could not load");
    expect(impressionText(ebay, null)).toBe("…");
    expect(impressionText(youtube, ready({ views: 4567 }))).toBe("4,567 views, all time");
  });
});
