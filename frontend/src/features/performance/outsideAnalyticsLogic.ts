/** What each box under Outside analytics shows, and how its figure is written. Pure functions. */

import { serverTime } from "../../lib/serverTime";
import type { OutsideFigures, OutsideSourceKey } from "./performanceApi";

export interface OutsideFigure {
  /** The name the API gives it. */
  key: string;
  label: string;
  percent?: boolean;
  hint: string;
  /** Why there is no figure although the service is connected. */
  none: string;
}

export interface OutsideSource {
  key: OutsideSourceKey;
  name: string;
  /** How to connect it, for the note that opens. */
  how: string;
  figures: OutsideFigure[];
}

const NO_FIGURE = "—";
const KEYS_NOTE = "Setting it up takes a few steps outside the app (docs/GO_LIVE.md, Outside analytics).";

export const OUTSIDE_SOURCES: OutsideSource[] = [
  {
    key: "ebay",
    name: "eBay",
    how: "Requires connecting your eBay seller account to the app, which is done in Sabo.",
    figures: [
      { key: "impressions", label: "Impressions", hint: "last 30 days", none: "no impressions yet" },
      {
        key: "click_through_percent",
        label: "Click-through",
        percent: true,
        hint: "of the times seen in eBay search, last 30 days",
        none: "not seen in eBay search yet",
      },
    ],
  },
  {
    key: "whatnot",
    name: "Whatnot",
    how: `Requires a read-only key from your Whatnot account. ${KEYS_NOTE}`,
    figures: [
      {
        key: "viewers",
        label: "Viewers, last show",
        hint: "different people who watched",
        none: "no counted show yet",
      },
    ],
  },
  {
    key: "youtube",
    name: "YouTube",
    how: `Requires a Google key and the channel's name. ${KEYS_NOTE}`,
    figures: [
      { key: "views", label: "Views", hint: "all videos, all time", none: "no views yet" },
      {
        key: "subscribers",
        label: "Subscribers",
        hint: "YouTube rounds this once it passes 1,000",
        none: "hidden in the channel's settings",
      },
    ],
  },
];

export function outsideValue(figure: OutsideFigure, loaded: OutsideFigures): string {
  const value = loaded.figures[figure.key] ?? null;
  if (value === null) return NO_FIGURE;
  return value.toLocaleString("en-US") + (figure.percent ? "%" : "");
}

/** What the figure counts. A Whatnot figure also says which show. */
export function outsideHint(figure: OutsideFigure, loaded: OutsideFigures): string {
  if ((loaded.figures[figure.key] ?? null) === null) return figure.none;
  const day = loaded.show_date
    ? serverTime(loaded.show_date).toLocaleDateString("en-US", { month: "short", day: "numeric" })
    : "";
  return [figure.hint, loaded.show_title, day].filter(Boolean).join(" · ");
}
