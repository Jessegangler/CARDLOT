// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Bookkeeping hub (flowchart pages B0 to B11), Xero-style menu.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import "./bookkeeping.css";
import type { Item, ViewProps } from "../../app/types";
import { BooksDashboard } from "./BooksDashboard";
import { ChartOfAccountsView } from "./ChartOfAccountsView";
import { ConnectBankFeedModal } from "./ConnectBankFeedModal";
import { MonthEndView } from "./MonthEndView";
import { PayoutReview } from "./PayoutReview";
import { ReconcileView } from "./ReconcileView";
import { ReportsView } from "./ReportsView";
import { XeroImportView } from "./XeroImportView";
import { YearEndView } from "./YearEndView";

export function BookkeepingView({ v }: ViewProps) {
  return (
    <>
      <div className="acct" style={{ flex: "1", display: "flex", flexDirection: "column", minWidth: "0" }}>
        {/* BACKEND: tab badges = GET /books/summary -> { payoutsWaiting, feedLinesUnmatched } */}
        <nav className="xNav">
          <button className="xBack" onClick={v.goHome}>
            ‹ CARDLOT
          </button>
          <span className="xOrg">JLJCARDLOT LLC</span>
          {(v.bkMenus ?? []).map((m: Item, mIndex: number) => (
            <Fragment key={mIndex}>
              <span style={{ position: "relative" }}>
                <button className={m.cls} onClick={m.go}>
                  {m.l}
                  {m.n ? (
                    <>
                      <span className="acctBadge">{m.n}</span>
                    </>
                  ) : null}
                </button>
                {m.open ? (
                  <>
                    <div className="xDrop">
                      {(m.items ?? []).map((i: Item, iIndex: number) => (
                        <Fragment key={iIndex}>
                          <button onClick={i.go}>
                            <span>{i.l}</span>
                            {i.n ? (
                              <>
                                <span className="acctBadge">{i.n}</span>
                              </>
                            ) : null}
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  </>
                ) : null}
              </span>
            </Fragment>
          ))}
          <span style={{ flex: "1" }}></span>
          <span style={{ fontSize: "12px", color: "#c9d4e2" }}>
            {v.me}
            {v.bkRole}
          </span>
        </nav>
        <main
          style={{
            flex: "1",
            minWidth: "0",
            padding: "18px 24px 30px",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
            maxWidth: "1240px",
            width: "100%",
            margin: "0 auto",
          }}
        >
          <div>
            <div className="acctCrumb">
              {"Accounting › "}
              {v.bkTitle} <span className="fc">{v.bkTabFc}</span>
            </div>
            <h1 className="acctH1">{v.bkTitle}</h1>
            <div style={{ fontSize: "12px", color: "var(--muted)" }}>{v.bkSub}</div>
          </div>
          {/* ---------- DASHBOARD ---------- */}
          {v.bkHome ? <BooksDashboard v={v} /> : null}
          {/* ---------- PAYOUT (review and approve) ---------- */}
          {v.bkReview ? <PayoutReview v={v} /> : null}
          {/* ---------- RECONCILE (bank account) ---------- */}
          {v.bkFeeds ? <ReconcileView v={v} /> : null}
          {/* ---------- MONTH END ---------- */}
          {v.bkMonth ? <MonthEndView v={v} /> : null}
          {/* ---------- REPORTS ---------- */}
          {v.bkReports ? <ReportsView v={v} /> : null}
          {/* ---------- YEAR END ---------- */}
          {v.bkYear ? <YearEndView v={v} /> : null}
          {/* ---------- CHART OF ACCOUNTS (laid out like Xero's) ---------- */}
          {v.bkCoa ? <ChartOfAccountsView v={v} /> : null}
          {/* ---------- IMPORT FROM XERO ---------- */}
          {v.bkXero ? <XeroImportView v={v} /> : null}
        </main>
        {/* Connect bank feed (aggregator Link flow, mocked). BACKEND: see "Live bank feed" notes in booksVals(). */}
        {v.bkFeedModal ? <ConnectBankFeedModal v={v} /> : null}
      </div>
    </>
  );
}
