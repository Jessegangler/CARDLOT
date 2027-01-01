// The row of Home's two boxes. Opening one (double-click, its corner button, or a double-click on a sales bar) grows
// it across the row and shrinks the other to a strip; double-clicking the strip swaps them. Escape closes (#137).

import { useEffect, useState, type ReactNode } from "react";
import type { DateRange } from "../performance/dateRange";
import { ListingsBox, SalesBox, type BoxMode, type Expandable } from "./HomeStats";

type Box = "listings" | "sales";

interface HomeStatsRowProps {
  range: DateRange;
  today: string;
  /** Which boxes are on (homeBoxes.ts). */
  shows: Record<Box, boolean>;
  impressions: ReactNode;
  openPerformance: () => void;
  openBooks?: (tab: string) => void;
}

export function HomeStatsRow({ range, today, shows, impressions, openPerformance, openBooks }: HomeStatsRowProps) {
  const [open, setOpen] = useState<Box | null>(null);
  const [startBar, setStartBar] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      // A card window open over the list closes first, on its own.
      if (event.key === "Escape" && !document.querySelector(".purchase-overlay")) setOpen(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  const control = (box: Box): Expandable => ({
    mode: (open === null ? "normal" : open === box ? "open" : "strip") as BoxMode,
    expand: (bar = null) => {
      setStartBar(box === "sales" ? bar : null);
      setOpen(box);
    },
    close: () => setOpen(null),
  });

  if (!shows.listings && !shows.sales) return null;
  return (
    <div className={open ? `home-stat-row home-stat-row-open open-${open}` : "home-stat-row"}>
      {shows.listings ? (
        <ListingsBox range={range} impressions={impressions} box={control("listings")} today={today} />
      ) : null}
      {shows.sales ? (
        <SalesBox
          range={range}
          today={today}
          box={control("sales")}
          startBar={startBar}
          openPerformance={openPerformance}
          openBooks={openBooks}
        />
      ) : null}
    </div>
  );
}
