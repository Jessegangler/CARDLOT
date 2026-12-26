// Performance: the side menu, the dates, and the page that is open. Every figure comes from the sales, expenses and
// cards on record (performanceApi.ts); where one cannot be shown, the page says what to import or connect.

import { useEffect, useState, type ComponentType } from "react";
import type { ViewProps } from "../../app/types";
import { mayOpen } from "../../lib/access";
import { PageMenu } from "../../lib/PageMenu";
import { useLoad } from "../bookkeeping/useLoad";
import { useCardSaved } from "../inventory/cards/cardLink";
import { CardsPage } from "./CardsPage";
import { ChannelsPage } from "./ChannelsPage";
import { DateRangePicker } from "./DateRangePicker";
import { FeesPage } from "./FeesPage";
import { GoalsPage } from "./GoalsPage";
import { KeptPage } from "./KeptPage";
import { LotsPage } from "./LotsPage";
import { MarketingPage } from "./MarketingPage";
import { OwnersPage } from "./OwnersPage";
import { OverviewPage } from "./OverviewPage";
import { ProfitPage } from "./ProfitPage";
import { firstRange, rangeBefore, todayLocal } from "./dateRange";
import { Problem, type PageProps } from "./page";
import "./performance.css";
import "./kept.css";
import { loadDataCheck, loadSales } from "./performanceApi";
import type { Period } from "./periods";

// The keys are in the address bar (app/pageAddress.ts).
const PAGES: { key: string; label: string; Page: ComponentType<PageProps>; usesDates: boolean }[] = [
  { key: "overview", label: "Overview", Page: OverviewPage, usesDates: true },
  { key: "kept", label: "What we kept", Page: KeptPage, usesDates: false },
  { key: "owners", label: "What each owner gets", Page: OwnersPage, usesDates: false },
  { key: "profit", label: "Sales and profit", Page: ProfitPage, usesDates: true },
  { key: "best", label: "What sells best", Page: CardsPage, usesDates: true },
  { key: "fees", label: "Fees and expenses", Page: FeesPage, usesDates: true },
  { key: "channels", label: "Channels", Page: ChannelsPage, usesDates: true },
  { key: "lots", label: "Lots and collections", Page: LotsPage, usesDates: false },
  { key: "marketing", label: "Marketing", Page: MarketingPage, usesDates: false },
  { key: "goals", label: "Goals", Page: GoalsPage, usesDates: false },
];

export function PerformanceView({ v }: ViewProps) {
  const today = todayLocal();
  // Set when a recap's sticky note on Home was clicked: the view then starts on Goals with that recap playing.
  const [recap, setRecap] = useState<Period | null>(v.recapToOpen?.period ?? null);
  const [viewer] = useState<string>(v.recapToOpen?.viewer ?? v.me);
  const open = PAGES.find((page) => page.key === v.perfPage) ?? PAGES[0];
  const [range, setRange] = useState(() => firstRange(today));
  const before = rangeBefore(range);
  const from = before?.from ?? range.from;
  const sales = useLoad(() => loadSales(from, range.to), `${from} ${range.to}`);
  useCardSaved(sales.reload);
  const check = useLoad(loadDataCheck);
  useEffect(() => {
    if (v.recapToOpen) v.recapOpened();
  }, [v]);
  const goTo = (key: string) => {
    v.openPerfPage(key);
    setRecap(null);
  };
  return (
    <div className="perf">
      <PageMenu
        title="Performance"
        pages={PAGES.filter(({ key }) => mayOpen("performance", key))}
        open={open.key}
        goTo={goTo}
      />
      <main className="page-main perf-main">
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
              openPage={goTo}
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
