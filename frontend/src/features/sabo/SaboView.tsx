// S.A.B.O. AI: Sales, Acquisitions, Bookkeeping, Operations assistant.
// RULE: Sabo drafts, a partner decides. Nothing is listed, bought, posted or sent without a click.

import { uses } from "../../lib/features";
import "./sabo.css";
import type { ViewProps } from "../../app/types";
import { inMenu } from "../../lib/access";
import { ConnectionNote } from "../../lib/ConnectionNote";
import { SlidingRow } from "../../lib/SlidingRow";
import { can } from "../../lib/whoIsIn";
import { SaboSeller } from "../inventory/saboSeller/SaboSeller";
import { BuyCheckTab } from "./BuyCheckTab";
import { ClosingSoonTab } from "./ClosingSoonTab";
import { ListedPrices } from "./ListedPrices";
import { SaboOperationsTab } from "./SaboOperationsTab";
import { SaboOverviewTab } from "./SaboOverviewTab";
import { SaboWatchesTab } from "./SaboWatchesTab";
import { SatTooLong } from "./SatTooLong";
import { Seasons } from "./Seasons";
import { WhatnotTab } from "./WhatnotTab";

const TABS = {
  home: "Overview",
  sell: "Sell on eBay",
  deals: "Closing soon (not yet)",
  buy: "Buy check",
  ops: "Operations",
  wn: "Whatnot (later)",
  watches: "What Sabo watches",
};
export type SaboTab = keyof typeof TABS;

/** What comes once eBay is connected, at the top of each tab (#440). Null: the tab works without it, or its own part
 * says so (Sabo's seller assistant). */
const NEEDS_EBAY: Record<SaboTab, string | null> = {
  home: "Once you are, Sabo lists the cards you approve, and watches your orders and payouts.",
  sell: null,
  deals: null,
  buy: null,
  ops: "Once you are, Sabo ends a listing when its card sells somewhere else. Until then, end listings by hand.",
  wn: null,
  watches: "Once you are, Sabo watches your listings, orders and payouts there too.",
};

export function SaboView({ v }: ViewProps) {
  const tab: SaboTab = v.saboTab;
  return (
    <main className="page-main page-middle" style={{ maxWidth: "1200px" }}>
      <div style={{ display: "flex", gap: "16px", alignItems: "center", flexWrap: "wrap" }}>
        <span className="sbAv sbAvL"></span>
        <div style={{ flex: "1", minWidth: "260px" }}>
          <h1 className="h2" style={{ margin: "0" }}>
            Sabo
          </h1>
          <div style={{ color: "var(--muted)", fontSize: "13px", marginTop: "2px" }}>
            Sales · Acquisitions · Bookkeeping · Operations. Sabo drafts, a partner decides.
          </div>
        </div>
      </div>
      <SlidingRow className="tab-row" open={tab}>
        {(Object.keys(TABS) as SaboTab[])
          .filter((key) => inMenu("sabo", key))
          .map((key) => (
            <button
              key={key}
              className={key === tab ? "acctTab acctTabOn" : "acctTab"}
              aria-current={key === tab ? "page" : undefined}
              onClick={() => v.openSaboTab(key)}
            >
              {key === "sell" && !uses("ebay") ? "Sat too long" : TABS[key]}
            </button>
          ))}
      </SlidingRow>
      {NEEDS_EBAY[tab] ? <ConnectionNote key={tab} to="ebay" what={NEEDS_EBAY[tab]} /> : null}
      {tab === "home" ? <SaboOverviewTab openTab={v.openSaboTab} openBooks={v.openBooks} goTo={v.goTo} /> : null}
      {tab === "sell" ? (
        <>
          <section className="sbSec" aria-label="Sat too long" style={{ marginBottom: "10px" }}>
            <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
              Sat too long
            </h2>
            <div className="sbWhat">Cards we've had through a season, or a year, without selling.</div>
            <SatTooLong />
            <Seasons canChange={can("goals")} />
          </section>
          {uses("ebay") ? (
            <>
              <section
                className="sbSec"
                aria-label="Prices to look at"
                style={{ marginBottom: "10px" }}
                hidden={!can("see_cost")}
              >
                <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
                  Prices to look at
                </h2>
                <div className="sbWhat">
                  Listed cards against what we sold the same card for ourselves, away from eBay, in the last 180 days.
                </div>
                {can("see_cost") ? <ListedPrices /> : null}
              </section>
              {can("see_cost") ? <SaboSeller /> : null}
            </>
          ) : null}
        </>
      ) : null}
      {tab === "deals" ? <ClosingSoonTab /> : null}
      {tab === "buy" ? <BuyCheckTab /> : null}
      {tab === "ops" ? <SaboOperationsTab openOperations={v.goOps} refreshTodos={v.refreshTodos} /> : null}
      {tab === "wn" ? <WhatnotTab /> : null}
      {tab === "watches" ? <SaboWatchesTab goTo={v.goTo} canChange={can("list_on_ebay")} /> : null}
    </main>
  );
}
