// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Payout review: the filled-in payout and its COGS side by side; one Approve posts both (B2, B11 A).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";

export function PayoutReview({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", fontSize: "13px" }}>
        <span style={{ color: "var(--muted)", padding: "6px 0" }}>Draft payouts:</span>
        {(v.bkWait ?? []).map((w: Item, wIndex: number) => (
          <Fragment key={wIndex}>
            <button onClick={w.go} style={css(w.style)}>
              {w.ref}
            </button>
          </Fragment>
        ))}
      </div>
      {v.bkNoWait ? (
        <>
          <section className="card" style={{ fontSize: "13px" }}>
            {"No draft payouts. Import a payout file from the Dashboard and it appears here, filled in. "}
            <button className="acctLink" onClick={v.bkGoHome}>
              Go to Dashboard
            </button>
          </section>
        </>
      ) : null}
      {v.bkHasPay ? (
        <>
          {/* BACKEND: GET /payouts/:id -> header, payout_lines joined to sales + cards, matched feed_line, attached file, two DRAFT journal entries */}
          <section className="card" style={{ display: "grid", gap: "14px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <div>
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                  {v.bkPay.ch}
                  {" payout"}
                </div>
                <div style={{ font: "600 20px Inter" }}>{v.bkPay.ref}</div>
              </div>
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <span className="acctStatus">Draft</span>
                <span className="fc">B11 A</span>
              </div>
            </div>
            <div className="acctFields">
              <div>
                <span>Date</span>
                {v.bkPay.date}
              </div>
              <div>
                <span>Reference</span>
                {v.bkPay.ref}
              </div>
              <div>
                <span>Source file</span>
                {"📎 "}
                {v.bkPay.file}
              </div>
              <div>
                <span>Bank deposit</span>
                {v.bkPay.dep}
              </div>
            </div>
            {/* BACKEND (Sabo in Bookkeeping): every field Sabo filled carries source + rule in the draft (payout_lines.match_method = item_code | title_pick | manual).
     Purple = filled by Sabo. Approve stays disabled until the reviewer ticks "I reviewed what Sabo filled" (stored as reviewed_by / reviewed_at on the draft, written to audit_log). */}
            <div className="sbBar">
              <span className="sbAv sbAvM"></span>
              <div style={{ flex: "1" }}>
                <b>Sabo filled this payout.</b> {v.bkSbSum}
                {" Purple fields are Sabo's. Review them, then approve."}
              </div>
              <span className="sbTag">Sabo-filled</span>
            </div>
            {/* BACKEND: sold-after-fees = price + shipping − order fees − order labels; profit = that − card.cost (B2 C). Yellow row = no Custom Label / Item ID match: show title suggestions, never guess. */}
            <div>
              <div className="acctHead">
                <b>
                  {"Cards sold in this payout "}
                  <span className="sbTag">
                    <span className="sbAv"></span>
                    {" matched by Sabo"}
                  </span>
                </b>
                <span className="fc">B2 A · B2 C</span>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Description</th>
                      <th className="num">Sold</th>
                      <th className="num">Shipping</th>
                      <th className="num">Fees</th>
                      <th className="num">Label</th>
                      <th className="num">Cost</th>
                      <th className="num">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.bkRows ?? []).map((r: Item, rIndex: number) => (
                      <Fragment key={rIndex}>
                        <tr style={{ background: r.bg, color: r.fg }}>
                          <td style={{ fontFamily: "monospace" }}>{r.serial}</td>
                          <td>
                            {r.title}
                            {r.picked ? (
                              <>
                                <span className="acctStatus" style={{ background: "#e3f4ea", color: "#13623f" }}>
                                  picked
                                </span>
                              </>
                            ) : null}
                          </td>
                          <td className="num">{r.sold}</td>
                          <td className="num">{r.ship}</td>
                          <td className="num">{r.fees}</td>
                          <td className="num">{r.label}</td>
                          <td className="num sbFill">{r.cost}</td>
                          <td className="num" style={{ color: r.pc }}>
                            {r.profit}
                          </td>
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="acctTotals">
                {(v.bkPay.stats ?? []).map((t: Item, tIndex: number) => (
                  <Fragment key={tIndex}>
                    <div>
                      <span>{t.l}</span>
                      <b>{t.v}</b>
                    </div>
                  </Fragment>
                ))}
              </div>
              {v.bkUnsure ? (
                <>
                  <div className="acctWarn" style={{ marginTop: "10px" }}>
                    <b>1 order has no item code.</b>
                    {" Which card was it? "}
                    <span className="fc">B2 A · 3rd match</span>
                    <div style={{ display: "grid", gap: "4px", marginTop: "6px" }}>
                      {(v.bkPickOpts ?? []).map((o: Item, oIndex: number) => (
                        <Fragment key={oIndex}>
                          <button onClick={o.go} style={css(o.style)}>
                            {o.l}
                            <span style={{ display: "block", fontWeight: "400", fontSize: "12px", color: "#5b6478" }}>
                              {o.s}
                            </span>
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
            {/* BACKEND: two DRAFT journal entries: 'eBay Payout [ID]' and 'COGS - eBay payout [ID]'. Debits = credits. POST /payouts/:id/approve posts both,
     sets cards Sold, reconciles the feed_line, attaches the CSV. Never posted apart (B11 A). */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "14px" }}>
              <div>
                <div className="acctHead">
                  <b>
                    {"Journal: payout "}
                    <span className="sbTag">
                      <span className="sbAv"></span>
                      {" Sabo-filled"}
                    </span>
                  </b>
                  <span className="fc">B2 B</span>
                </div>
                <table className="sbFill">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="num">Debit</th>
                      <th className="num">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.bkLeft ?? []).map((l: Item, lIndex: number) => (
                      <Fragment key={lIndex}>
                        <tr>
                          <td>
                            {l.acc}
                            <div style={{ color: "var(--muted)", fontSize: "11px" }}>{l.desc}</div>
                          </td>
                          <td className="num">{l.dr}</td>
                          <td className="num">{l.cr}</td>
                        </tr>
                      </Fragment>
                    ))}
                    <tr className="acctTot">
                      <td>Total</td>
                      <td className="num">{v.bkLeftT}</td>
                      <td className="num">{v.bkLeftC}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div>
                <div className="acctHead">
                  <b>
                    {"Journal: cost of goods sold "}
                    <span className="sbTag">
                      <span className="sbAv"></span>
                      {" Sabo-filled"}
                    </span>
                  </b>
                  <span className="fc">B0 · B11 A</span>
                </div>
                <table className="sbFill">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="num">Debit</th>
                      <th className="num">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.bkRight ?? []).map((l: Item, lIndex: number) => (
                      <Fragment key={lIndex}>
                        <tr>
                          <td>
                            {l.acc}
                            <div style={{ color: "var(--muted)", fontSize: "11px" }}>{l.desc}</div>
                          </td>
                          <td className="num">{l.dr}</td>
                          <td className="num">{l.cr}</td>
                        </tr>
                      </Fragment>
                    ))}
                    <tr className="acctTot">
                      <td>Total</td>
                      <td className="num">{v.bkRightT}</td>
                      <td className="num">{v.bkRightT}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "4px" }}>
                  Filled from each card's cost in inventory. No COGS journal to type.
                </div>
              </div>
            </div>
            {/* BACKEND: checks computed server-side on every draft (B2 C). Any failed check keeps it Draft and disables Approve. */}
            <div>
              <div className="acctHead">
                <b>Checks</b>
                <span className="fc">B2 C</span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                  gap: "2px 16px",
                  marginTop: "4px",
                }}
              >
                {(v.bkChecks ?? []).map((c: Item, cIndex: number) => (
                  <Fragment key={cIndex}>
                    <div style={{ fontSize: "13px" }}>
                      <b style={{ color: c.c, display: "inline-block", width: "16px" }}>{c.i}</b>
                      {c.t}
                    </div>
                  </Fragment>
                ))}
              </div>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
                borderTop: "1px solid var(--line)",
                paddingTop: "12px",
              }}
            >
              <button className="btn2" onClick={v.bkSbToggle} aria-pressed={v.bkSbOk} style={{ marginRight: "auto" }}>
                {v.bkSbOkBox}
                {" I reviewed what Sabo filled"}
              </button>
              <button className="btn2" onClick={v.bkReject}>
                Reject
              </button>
              <button className="btn" onClick={v.bkApprove}>
                {v.bkApproveLabel}
              </button>
            </div>
          </section>
        </>
      ) : null}
    </>
  );
}
