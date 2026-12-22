/** The home page's lines about eBay, Whatnot and YouTube, written from their real figures. Pure functions. */

import type { OutsideFigures, OutsideSourceKey } from "../performance/performanceApi";

/** null while a service is still loading or could not be asked. */
export type OutsideNow = Record<OutsideSourceKey, OutsideFigures | null>;

export interface Highlight {
  text: string;
  date: string;
  up: boolean;
  down: boolean;
  /** The service the news comes from. News without one comes from the app's own records. */
  source?: OutsideSourceKey;
  /** Made up, until the real figure is there. */
  example?: boolean;
}

/** eBay's report can run a few days behind, so a small drop or rise is not news. */
const EBAY_NEWS_SHARE = 0.1;
const MILESTONE_STEPS = [5, 2, 1];

const count = (value: number) => value.toLocaleString("en-US");

/** Swaps each example about a connected service for its real news, or drops it when there is none. */
export function currentHighlights(examples: Highlight[], now: OutsideNow): Highlight[] {
  return examples.flatMap((example): Highlight[] => {
    const { source } = example;
    if (!source || now[source]?.state === "not_connected") return [{ ...example, example: true }];
    const figures = now[source]?.state === "ready" ? now[source].figures : {};
    const news = NEWS[source](figures);
    return news ? [{ ...news, source }] : [];
  });
}

type Figures = OutsideFigures["figures"];

const NEWS: Record<OutsideSourceKey, (figures: Figures) => Highlight | null> = {
  ebay: ({ impressions, impressions_before: before }) => {
    if (impressions == null || !before || Math.abs(impressions - before) < before * EBAY_NEWS_SHARE) return null;
    const up = impressions > before;
    const text = `eBay impressions ${up ? "up" : "down"} from ${count(before)} to ${count(impressions)} vs the 30 days before.`;
    return { text, date: "Last 30 days", up, down: !up };
  },
  whatnot: ({ impressions_last_show: last, impressions_show_before: before }) => {
    if (last == null || before == null || last === before) return null;
    const up = last > before;
    const text = `Last Whatnot stream: ${up ? "+" : "−"}${count(Math.abs(last - before))} impressions vs the stream before.`;
    return { text, date: "Latest stream", up, down: !up };
  },
  youtube: ({ views }) => {
    const passed = milestone(views ?? 0);
    return passed
      ? { text: `YouTube channel passed ${count(passed)} views.`, date: "All time", up: true, down: false }
      : null;
  },
};

/** The highest of 100, 200, 500, 1,000, 2,000, 5,000 and so on that was reached, or null below 100. */
export function milestone(value: number): number | null {
  if (value < 100) return null;
  const size = 10 ** (String(Math.floor(value)).length - 1);
  return size * MILESTONE_STEPS.find((step) => step * size <= value)!;
}

/** The "Impressions" lines. YouTube only shares views, and only for all time. */
export const IMPRESSION_LINES: {
  source: OutsideSourceKey;
  name: string;
  figure: string;
  example: number;
  unit: string;
}[] = [
  { source: "ebay", name: "eBay", figure: "impressions_90_days", example: 240000, unit: "" },
  { source: "whatnot", name: "Whatnot", figure: "impressions_90_days", example: 120000, unit: "" },
  { source: "youtube", name: "YouTube", figure: "views", example: 2590, unit: " views, all time" },
];

export function impressionText(line: (typeof IMPRESSION_LINES)[number], now: OutsideFigures | null): string {
  if (!now) return "…";
  if (now.state === "not_connected") return `${count(line.example)}${line.unit} (example)`;
  if (now.state === "error") return "could not load";
  const value = now.figures[line.figure] ?? null;
  return value === null ? "none yet" : count(value) + line.unit;
}
