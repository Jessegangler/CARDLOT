// Performance: the side menu, the dates, and the page that is open. Every figure comes from the sales, expenses and
// cards on record (performanceApi.ts); where one cannot be shown, the page says what to import or connect.

import { useEffect, useState, type ComponentType } from "react";
import type { ViewProps } from "../../app/types";
import { useLoad } from "../bookkeeping/useLoad";
import { CardsPage } from "./CardsPage";
import { ChannelsPage } from "./ChannelsPage";
import { DateRangePicker } from "./DateRangePicker";
import { FeesPage } from "./FeesPage";
import { GoalsPage } from "./GoalsPage";
import { LotsPage } from "./LotsPage";
import { MarketingPage } from "./MarketingPage";
import { OverviewPage } from "./OverviewPage";
import { ProfitPage } from "./ProfitPage";
import { presets, rangeBefore, todayLocal, type DateRange } from "./dateRange";
import { Problem, type PageProps } from "./page";
import "./performance.css";
import { loadDataCheck, loadSales } from "./performanceApi";
import type { Period } from "./periods";

const PAGES: { label: string; Page: ComponentType<PageProps>; usesDates: boolean }[] = [
  { label: "Overview", Page: OverviewPage, usesDates: true },
  { label: "Sales and profit", Page: ProfitPage, usesDates: true },
  { label: "What sells best", Page: CardsPage, usesDates: true },
  { label: "Fees and expenses", Page: FeesPage, usesDates: true },
  { label: "Channels", Page: ChannelsPage, usesDates: true },
  { label: "Lots and collections", Page: LotsPage, usesDates: false },
  { label: "Marketing", Page: MarketingPage, usesDates: false },
  { label: "Goals", Page: GoalsPage, usesDates: false },
];
const GOALS_PAGE = PAGES[PAGES.length - 1];
const FIRST_RANGE = "Last 90 days";

export function PerformanceView({ v }: ViewProps) {
  const today = todayLocal();
  // Set when a recap's sticky note on Home was clicked: the view then starts on Goals with that recap playing.
  const [recap, setRecap] = useState<Period | null>(v.recapToOpen?.period ?? null);
  const [viewer] = useState<string>(v.recapToOpen?.viewer ?? v.me);
  const [open, setOpen] = useState(recap ? GOALS_PAGE : PAGES[0]);
  const [range, setRange] = useState<DateRange>(
    () => presets(today).find((preset) => preset.label === FIRST_RANGE) as DateRange,
  );
  const before = rangeBefore(range);
  const from = before?.from ?? range.from;
  const sales = useLoad(() => loadSales(from, range.to), `${from} ${range.to}`);
  const check = useLoad(loadDataCheck);
  useEffect(() => {
    if (v.recapToOpen) v.recapOpened();
  }, [v]);
  const goTo = (page: (typeof PAGES)[number]) => {
    setOpen(page);
    setRecap(null);
  };
  return (
    <div className="perf">
      <aside className="perf-side">
        <div className="lbl">Performance</div>
        {PAGES.map((page) => (
          <button key={page.label} className={page === open ? "sp spOn" : "sp"} onClick={() => goTo(page)}>
            {page.label}
          </button>
        ))}
      </aside>
      <main className="perf-main">
        <div className="perf-head">
          <div>
            <div className="perf-kicker">CARDLOT SCOREBOARD</div>
            <h1 className="h2">{open === PAGES[0] ? "Performance" : open.label}</h1>
          </div>
          {open.usesDates ? <DateRangePicker range={range} today={today} change={setRange} /> : null}
        </div>
        <Problem error={sales.error} />
        <Problem error={check.error} />
        {sales.data && check.data ? (
          <div className={sales.loading ? "perf-page loading" : "perf-page"}>
            <open.Page
              sales={sales.data}
              check={check.data}
              range={range}
              before={before}
              openBooks={v.openBooks}
              openInventory={v.openInventory}
              reload={sales.reload}
              recap={recap}
              viewer={viewer}
            />
          </div>
        ) : null}
        {!sales.data && sales.loading ? <div className="lbl">Loading…</div> : null}
      </main>
    </div>
  );
}
