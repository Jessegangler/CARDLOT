/** The home page's lines about eBay, Whatnot and YouTube, written from their real figures. Pure functions. */

import type { OutsideFigures, OutsideSourceKey } from "../performance/performanceApi";

/** null while a service is still loading or could not be asked. */
export type OutsideNow = Record<OutsideSourceKey, OutsideFigures | null>;

export interface Highlight {
  text: string;
  date: string;
  up: boolean;
  down: boolean;
}

/** What each service still needs before its figures can show. */
const CONNECTIONS: Record<OutsideSourceKey, { name: string; connection: string }> = {
  ebay: { name: "eBay", connection: "Jesse's eBay sign-in" },
  whatnot: { name: "Whatnot", connection: "a Whatnot key" },
  youtube: { name: "YouTube", connection: "a YouTube API key" },
};

/** eBay's report can run a few days behind, so a small drop or rise is not news. */
const EBAY_NEWS_SHARE = 0.1;
const MILESTONE_STEPS = [5, 2, 1];

const count = (value: number) => value.toLocaleString("en-US");

/** The services nobody has connected yet, ready for a NotConnected note; null when all are. */
export function notConnected(now: OutsideNow): { names: string; connection: string } | null {
  const missing = (Object.keys(CONNECTIONS) as OutsideSourceKey[])
    .filter((source) => now[source]?.state === "not_connected")
    .map((source) => CONNECTIONS[source]);
  if (missing.length === 0) return null;
  return {
    names: inWords(missing.map(({ name }) => name)),
    connection: inWords(missing.map(({ connection }) => connection)),
  };
}

function inWords(words: string[]): string {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The news from the connected services that have any. */
export function outsideHighlights(now: OutsideNow): Highlight[] {
  return (Object.keys(NEWS) as OutsideSourceKey[]).flatMap((source) => {
    const news = now[source]?.state === "ready" ? NEWS[source](now[source].figures) : null;
    return news ? [news] : [];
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
  unit: string;
}[] = [
  { source: "ebay", name: "eBay", figure: "impressions_90_days", unit: ", last 90 days" },
  { source: "whatnot", name: "Whatnot", figure: "impressions_90_days", unit: ", last 90 days" },
  { source: "youtube", name: "YouTube", figure: "views", unit: " views, all time" },
];

export function impressionText(line: (typeof IMPRESSION_LINES)[number], now: OutsideFigures | null): string {
  if (!now) return "…";
  if (now.state === "error") return "could not load";
  const value = now.figures[line.figure] ?? null;
  return value === null ? "none yet" : count(value) + line.unit;
}
