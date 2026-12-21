// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Bookkeeping dashboard: bank accounts, file drop, payouts to review, account watchlist, problems.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function BooksDashboard({ v }: ViewProps) {
  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
          gap: "14px",
          alignItems: "start",
        }}
      >
        {/* BACKEND: GET /accounts?type=bank -> per account: last statement balance + date, book balance, count of unreconciled feed_lines (B7) */}
        <section className="card">
          <div className="acctHead">
            <b>Business bank</b>
            <span className="fc">B7</span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr auto",
              gap: "4px 12px",
              fontSize: "13px",
              margin: "10px 0",
            }}
          >
            <span>Statement balance (Dec 19)</span>
            <b className="num">{v.bkStmt}</b>
            <span>Balance in CARDLOT</span>
            <b className="num">{v.bkBooks}</b>
          </div>
          {v.bkUnrecN ? (
            <>
              <button className="btn" onClick={v.bkGoFeeds}>
                {"Reconcile "}
                {v.bkUnrecN}
                {" items"}
              </button>
            </>
          ) : null}
          {/* BACKEND: live bank feed status + Connect flow. See "Live bank feed" notes in booksVals(). */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              marginTop: "10px",
              fontSize: "12px",
              color: "var(--muted)",
            }}
          >
            <span>
              <span style={{ color: v.bkFeedDot }}>●</span> {v.bkFeedStatus}
            </span>
            {v.bkFeedOff ? (
              <>
                <button className="acctLink" onClick={v.bkFeedStart}>
                  Connect bank feed
                </button>
              </>
            ) : null}
            {v.bkFeedOn ? (
              <>
                <button className="acctLink" onClick={v.bkFeedRefresh}>
                  Refresh
                </button>
              </>
            ) : null}
          </div>
          <div
            style={{
              borderTop: "1px solid var(--line)",
              marginTop: "10px",
              paddingTop: "8px",
              display: "flex",
              gap: "14px",
              fontSize: "12px",
            }}
          >
            <span>PayPal · nothing to reconcile</span>
            <span>Venmo business · nothing to reconcile</span>
          </div>
        </section>
        {/* BACKEND (B11 A, click 1): POST /books/upload (multipart, one or many files). Server detects the file from its header row (B10 C column maps),
     refuses duplicates (same payout ID / same feed line) and unknown files with a reason, never half-imports. For a payout file: sort lines (B2 D / B3),
     match orders to cards (Custom Label = serial, then eBay Item ID, then title suggestion), read each card's cost (price + grading),
     build DRAFT payout entry + DRAFT COGS entry, look for the bank deposit in feed_lines. Streams the steps below, then opens the payout. */}
        <section className="card">
          <div className="acctHead">
            <b>Import a file</b>
            <span className="fc">B11 A</span>
          </div>
          {v.bkNotReading ? (
            <>
              <button onClick={v.bkUpload} className="bkDrop">
                {"Drag a file here, or "}
                <u>browse</u>
                <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginTop: "4px" }}>
                  eBay payout CSV · eBay monthly report · Whatnot Ledger · bank, PayPal or Venmo statement
                </span>
              </button>
            </>
          ) : null}
          {v.bkReading ? (
            <>
              <div style={{ fontSize: "13px", fontWeight: "600", margin: "8px 0 4px" }}>Importing eBay payout CSV…</div>
              {(v.bkReadSteps ?? []).map((r: Item, rIndex: number) => (
                <Fragment key={rIndex}>
                  <div style={{ display: "flex", gap: "8px", padding: "2px 0", fontSize: "12px", fontWeight: r.w }}>
                    <span style={{ width: "14px", color: r.c }}>{r.i}</span>
                    <span>{r.t}</span>
                  </div>
                </Fragment>
              ))}
            </>
          ) : null}
          {v.bkRefused ? (
            <>
              <div className="acctWarn">
                {v.bkRefused} <span className="fc">B2 C</span>
              </div>
            </>
          ) : null}
          <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "8px" }}>
            The app fills in sales, fees, labels and the COGS for every card, then you review and approve.
          </div>
        </section>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
          gap: "14px",
          alignItems: "start",
        }}
      >
        {/* BACKEND: GET /payouts?status=Draft */}
        <section className="card" style={{ padding: "0" }}>
          <div className="acctHead" style={{ padding: "12px 14px" }}>
            <b>Payouts to review</b>
            <span className="fc">B2 · B3</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Payout</th>
                <th>Date</th>
                <th className="num">Cards</th>
                <th className="num">Net</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {(v.bkWait ?? []).map((w: Item, wIndex: number) => (
                <Fragment key={wIndex}>
                  <tr>
                    <td>
                      <button className="acctLink" onClick={w.go2}>
                        {w.ref}
                      </button>
                    </td>
                    <td>{w.date}</td>
                    <td className="num">{w.n}</td>
                    <td className="num">{w.net}</td>
                    <td>
                      <span className="acctStatus">{w.status}</span>
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
          {v.bkNoWait ? (
            <>
              <div style={{ padding: "12px 14px", fontSize: "13px", color: "var(--muted)" }}>No payouts waiting.</div>
            </>
          ) : null}
        </section>
        {/* BACKEND: account watchlist = sum of posted journal_lines per account for this month and year to date */}
        <section className="card" style={{ padding: "0" }}>
          <div className="acctHead" style={{ padding: "12px 14px" }}>
            <b>Account watchlist</b>
            <span className="fc">B9 B</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th className="num">This month</th>
                <th className="num">Year to date</th>
              </tr>
            </thead>
            <tbody>
              {(v.bkWatch ?? []).map((a: Item, aIndex: number) => (
                <Fragment key={aIndex}>
                  <tr>
                    <td>{a.a}</td>
                    <td className="num">{a.m}</td>
                    <td className="num">{a.y}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      {/* BACKEND: GET /books/review-list + GET /books/problems (nightly job: payout with no deposit, card sold twice, hold not released, payout not requested, recurring charge changed) (B0, B11 B) */}
      <section className="card" style={{ padding: "0" }}>
        <div className="acctHead" style={{ padding: "12px 14px" }}>
          <b>Things to look at</b>
          <span className="fc">B0 · B11 B</span>
        </div>
        <table>
          <tbody>
            {(v.bkTodo ?? []).map((r: Item, rIndex: number) => (
              <Fragment key={rIndex}>
                <tr>
                  <td style={{ width: "60%" }}>
                    {r.t}
                    <div style={{ fontSize: "12px", color: "var(--muted)" }}>{r.s}</div>
                  </td>
                  <td className="num">
                    <button className="acctLink" onClick={r.go}>
                      {r.b}
                    </button>
                  </td>
                </tr>
              </Fragment>
            ))}
            {(v.bkProbs ?? []).map((r: Item, rIndex: number) => (
              <Fragment key={rIndex}>
                <tr>
                  <td>
                    {r.t}
                    <div style={{ fontSize: "12px", color: "var(--muted)" }}>{r.s}</div>
                  </td>
                  <td className="num" style={{ color: "var(--muted)", fontSize: "12px" }}>
                    Found by the app
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
      {v.bkHasAppr ? (
        <>
          <section className="card" style={{ padding: "0" }}>
            <div className="acctHead" style={{ padding: "12px 14px" }}>
              <b>Approved this session</b>
              <span className="fc">B2 B</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Payout</th>
                  <th className="num">Cards</th>
                  <th className="num">Net</th>
                  <th className="num">Profit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(v.bkAppr ?? []).map((a: Item, aIndex: number) => (
                  <Fragment key={aIndex}>
                    <tr>
                      <td>{a.when}</td>
                      <td>{a.ref}</td>
                      <td className="num">{a.n}</td>
                      <td className="num">{a.net}</td>
                      <td className="num">{a.profit}</td>
                      <td>
                        <span className="acctStatus" style={{ background: "#e3f4ea", color: "#13623f" }}>
                          Reconciled
                        </span>
                      </td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : null}
    </>
  );
}
