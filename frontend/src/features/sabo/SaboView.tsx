// S.A.B.O. AI: Sales, Acquisitions, Bookkeeping, Operations assistant.
// RULE: Sabo drafts, a partner decides. Nothing is listed, bought, posted or sent without a click.

import "./sabo.css";
import type { ViewProps } from "../../app/types";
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
  buy: "Buy check (not yet)",
  ops: "Operations",
  wn: "Whatnot (later)",
  watches: "What Sabo watches",
};
export type SaboTab = keyof typeof TABS;

export function SaboView({ v }: ViewProps) {
  const tab: SaboTab = v.saboTab;
  const canChange = v.role !== "accountant";
  return (
    <main
      style={{
        padding: "24px",
        maxWidth: "1200px",
        margin: "0 auto",
        width: "100%",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: "14px",
      }}
    >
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
      <div style={{ display: "flex", gap: "2px", flexWrap: "wrap", borderBottom: "1px solid var(--line)" }}>
        {(Object.keys(TABS) as SaboTab[]).map((key) => (
          <button
            key={key}
            className={key === tab ? "acctTab acctTabOn" : "acctTab"}
            onClick={() => v.openSaboTab(key)}
          >
            {TABS[key]}
          </button>
        ))}
      </div>
      {tab === "home" ? (
        <SaboOverviewTab openTab={v.openSaboTab} openBooks={v.openBooks} goTo={v.goTo} canChange={canChange} />
      ) : null}
      {tab === "sell" ? (
        <>
          <section className="sbSec" aria-label="Sat too long" style={{ marginBottom: "10px" }}>
            <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
              Sat too long
            </h2>
            <div className="sbWhat">Cards we've had through a season, or a year, without selling.</div>
            <SatTooLong />
            <Seasons canChange={canChange} />
          </section>
          <section className="sbSec" aria-label="Prices to look at" style={{ marginBottom: "10px" }}>
            <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
              Prices to look at
            </h2>
            <div className="sbWhat">
              Listed cards against what we sold the same card for ourselves, away from eBay, in the last 180 days.
            </div>
            <ListedPrices />
          </section>
          <SaboSeller />
        </>
      ) : null}
      {tab === "deals" ? <ClosingSoonTab /> : null}
      {tab === "buy" ? <BuyCheckTab /> : null}
      {tab === "ops" ? (
        <SaboOperationsTab openOperations={v.goOps} canChange={canChange} refreshTodos={v.refreshTodos} />
      ) : null}
      {tab === "wn" ? <WhatnotTab /> : null}
      {tab === "watches" ? <SaboWatchesTab goTo={v.goTo} canChange={canChange} /> : null}
    </main>
  );
}
