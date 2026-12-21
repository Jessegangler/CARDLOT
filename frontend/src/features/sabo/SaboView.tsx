// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// S.A.B.O. AI: Sales, Acquisitions, Bookkeeping, Operations assistant.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import "./sabo.css";
import type { Item, ViewProps } from "../../app/types";
import { BuyCheckTab } from "./BuyCheckTab";
import { ClosingSoonTab } from "./ClosingSoonTab";
import { SaboOverviewTab } from "./SaboOverviewTab";
import { SellOnEbayTab } from "./SellOnEbayTab";
import { WhatnotTab } from "./WhatnotTab";

export function SaboView({ v }: ViewProps) {
  return (
    <>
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
        {/* BACKEND (Sabo header + overview): GET /sabo/summary -> counts per pillar (same queries as each tab) + last 20 rows of audit_log where actor = 'sabo' or action came from a Sabo draft. */}
        <div style={{ display: "flex", gap: "16px", alignItems: "center", flexWrap: "wrap" }}>
          <span className="sbAv sbAvL"></span>
          <div style={{ flex: "1", minWidth: "260px" }}>
            <h1 className="h2" style={{ margin: "0" }}>
              Sabo
            </h1>
            <div style={{ fontSize: "15px", fontWeight: "600", marginTop: "2px" }}>{v.sbStatus}</div>
            <div style={{ color: "var(--muted)", fontSize: "13px", marginTop: "2px" }}>
              Sales · Acquisitions · Bookkeeping · Operations. Sabo drafts, a partner decides.
            </div>
          </div>
          <div style={{ fontSize: "12px", color: "var(--muted)", textAlign: "right" }}>
            {"Last check "}
            {v.saboAsOf}
            <br />
            eBay sold prices, last 90 days
          </div>
        </div>
        <div style={{ display: "flex", gap: "2px", flexWrap: "wrap", borderBottom: "1px solid var(--line)" }}>
          {(v.saboTabs ?? []).map((t: Item, tIndex: number) => (
            <Fragment key={tIndex}>
              <button className={t.cls} onClick={t.go}>
                {t.l}
                {t.n ? (
                  <>
                    <span className="acctBadge">{t.n}</span>
                  </>
                ) : null}
              </button>
            </Fragment>
          ))}
        </div>
        {v.sbHome ? <SaboOverviewTab v={v} /> : null}
        {/* BACKEND (Sell on eBay = price watch): GET /sabo/price-watch -> every Hold / Listed / At grader card with { market, compsCount, upVsCost, suggestion, suggestedPrice }.
     Suggestion rules are in saboVals() calc(). Sorted: list now, raise, drop, under floor, ok, none. "List on eBay" opens the card with the eBay draft filled. */}
        {v.sbSell ? <SellOnEbayTab v={v} /> : null}
        {/* BACKEND (Closing soon = deal finder, Sabo "Acquisitions"): GET /sabo/deals -> auctions ending in the next 30 minutes that match a card we know, with market and maxBid.
     Full job steps are in the CLOSING SOON note in saboVals(). NOTIFY ONLY: "Open on eBay" opens eBay; the partner bids by hand. Watching / Skip are saved per item and logged. */}
        {v.sbDeals ? <ClosingSoonTab v={v} /> : null}
        {/* BACKEND (Buy check, Sabo "Acquisitions"): POST /sabo/buy-check { photo | text, ask } -> { match, comps, market, maxBuy, verdict }.
     maxBuy = market x (1 − 0.15 fees − 0.30 margin) − $0.75 supplies. Verdict: ask <= maxBuy BUY · ask <= maxBuy x 1.3 COUNTER at maxBuy · else PASS.
     "Bought it" writes a draft row to a show lot (lots + bulk add), not to the books. The partner finishes it in Bulk add (7c). */}
        {v.sbBuy ? <BuyCheckTab v={v} /> : null}
        {/* BACKEND (Show day autopilot, Sabo "Operations"): trigger = a calendar event of type 'show' within 24 hours.
     Draft = to-dos per role (Lucas run sheet + cash box, Jaren ships, Jesse deposits cash and checks the mileage leg) + run sheet of Hold cards with floor and ask prices.
     "Add these to-dos" POST /tasks (one per row) + a notification to each partner. Mileage = a draft leg in the Operations hub Mileage log (one home for mileage). */}
        {v.sbOps ? (
          <>
            <div className="sbSec">
              <div className="sbSecH">
                <div>
                  <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
                    Show day planner
                  </h2>
                  <div className="sbWhat">
                    What Sabo does: when a show is on the calendar, it builds everyone's to-dos (Lucas packs and runs
                    the table, Jaren ships, Jesse banks the cash), Lucas's run sheet with prices, and Jaren's ship list.
                    One click adds them.
                  </div>
                </div>
              </div>
              <div className="card" style={{ display: "flex", gap: "14px", alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ fontSize: "30px" }}>📅</div>
                <div style={{ flex: "1", minWidth: "240px" }}>
                  <div className="lbl">Next show</div>
                  <div style={{ fontWeight: "700", fontSize: "16px" }}>
                    Card show, Saginaw · today, Dec 21 at 5:00 PM · Table 14
                  </div>
                  <div style={{ fontSize: "13px", color: "var(--muted)" }}>
                    Sabo drafted the to-dos and the run sheet. Nothing is sent until you add them.
                  </div>
                </div>
                {v.sbNotDrafted ? (
                  <>
                    <button className="btn" onClick={v.sbDraftTodos}>
                      Add these to-dos
                    </button>
                  </>
                ) : null}
                {v.sbDrafted ? (
                  <>
                    <span className="chip" style={{ background: "#dcfce7", color: "#166534" }}>
                      ✓ Added to everyone's to-do list
                    </span>
                  </>
                ) : null}
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1.3fr) minmax(0, 1fr)",
                  gap: "14px",
                  alignItems: "start",
                }}
              >
                <div className="card" style={{ padding: "0", overflow: "auto" }}>
                  <div style={{ padding: "12px 14px" }} className="lbl">
                    To-dos Sabo drafted
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>Who</th>
                        <th>To-do</th>
                        <th>Due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.sbTodoPreview ?? []).map((t: Item, tIndex: number) => (
                        <Fragment key={tIndex}>
                          <tr>
                            <td style={{ fontWeight: "600" }}>{t.w}</td>
                            <td style={{ fontSize: "13px" }}>{t.t}</td>
                            <td style={{ fontSize: "13px", whiteSpace: "nowrap" }}>{t.d}</td>
                          </tr>
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="card" style={{ padding: "0", overflow: "hidden" }}>
                  <div
                    style={{
                      padding: "12px 14px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span className="lbl">Run sheet for Lucas: Hold cards</span>
                    <button className="btn2" onClick={v.sbPrint}>
                      Print
                    </button>
                  </div>
                  <table>
                    <thead>
                      <tr>
                        <th>Card</th>
                        <th>Ask</th>
                        <th>Lowest OK</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.sbShowRows ?? []).map((r: Item, rIndex: number) => (
                        <Fragment key={rIndex}>
                          <tr>
                            <td style={{ fontSize: "13px" }}>
                              <span style={{ fontFamily: "monospace", color: "var(--muted)" }}>{r.serial}</span>{" "}
                              {r.title}
                            </td>
                            <td style={{ fontWeight: "700" }}>{r.ask}</td>
                            <td>{r.floor}</td>
                          </tr>
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        ) : null}
        {/* BACKEND (Shipping watch): sold cards without tracking. ship_by from the order (eBay handling time). Reminder to Jaren 24 h before ship_by; red when due today.
     "Mark shipped" later = upload tracking to eBay (Fulfillment API shipping fulfillment) and set card.shipped_at. */}
        {v.sbOps ? (
          <>
            <div className="sbSec" style={{ marginTop: "10px" }}>
              <div className="sbSecH">
                <div>
                  <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
                    Shipping watch
                  </h2>
                  <div className="sbWhat">
                    What Sabo does: tracks every sold card until it ships. It reminds Jaren the day before the ship-by
                    date and warns everyone if one is late.
                  </div>
                </div>
                <button className="btn2" onClick={v.sbNudge}>
                  Remind Jaren now
                </button>
              </div>
              <div className="card" style={{ padding: "0", overflow: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Card</th>
                      <th>Sold on</th>
                      <th>Sold</th>
                      <th>Ship by</th>
                      <th>Ship to</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.sbShipRows ?? []).map((r: Item, rIndex: number) => (
                      <Fragment key={rIndex}>
                        <tr>
                          <td style={{ fontSize: "13px" }}>
                            <span style={{ fontFamily: "monospace", color: "var(--muted)" }}>{r.serial}</span> {r.t}
                          </td>
                          <td>{r.ch}</td>
                          <td>{r.sold}</td>
                          <td style={{ fontWeight: "700" }}>
                            {r.by}
                            {r.late ? (
                              <>
                                <span className="chip" style={{ background: "#fee2e2", color: "#991b1b" }}>
                                  due today
                                </span>
                              </>
                            ) : null}
                          </td>
                          <td style={{ fontSize: "13px" }}>{r.to}</td>
                          <td>
                            {r.notDone ? (
                              <>
                                <button className="btn2" onClick={r.mark}>
                                  Mark shipped
                                </button>
                              </>
                            ) : null}
                            {r.done ? (
                              <>
                                <span className="chip" style={{ background: "#dcfce7", color: "#166534" }}>
                                  ✓ Shipped
                                </span>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize: "12px", color: "var(--muted)" }}>Late shipments hurt our eBay seller level.</div>
            </div>
          </>
        ) : null}
        {/* BACKEND (Deadlines): calendar events of type tax / renew / dead + month-end lock (B8 A) + year-end package (B8 C). Sabo adds each deadline's checklist as to-dos
     for its owner 7 days before (or on click). Michigan sales tax due date: confirm with Treasury when building; shown as "to confirm". */}
        {v.sbOps ? (
          <>
            <div className="sbSec" style={{ marginTop: "10px" }}>
              <div className="sbSecH">
                <div>
                  <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
                    Deadlines
                  </h2>
                  <div className="sbWhat">
                    What Sabo does: keeps sales tax, month end, year end and renewals on the calendar, and turns each
                    one into a checklist for whoever owns it.
                  </div>
                </div>
              </div>
              <div className="card" style={{ padding: "0", overflow: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Due</th>
                      <th>Deadline</th>
                      <th>Owner</th>
                      <th>Days left</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.sbDeadlines ?? []).map((d: Item, dIndex: number) => (
                      <Fragment key={dIndex}>
                        <tr>
                          <td style={{ whiteSpace: "nowrap", fontWeight: "600" }}>{d.due}</td>
                          <td style={{ fontSize: "13px" }}>
                            {d.t}
                            <div style={{ fontSize: "12px", color: "var(--muted)" }}>{d.sub}</div>
                          </td>
                          <td>{d.who}</td>
                          <td>
                            <span className="chip" style={{ background: d.bg, color: d.fg }}>
                              {d.left}
                            </span>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            {d.notAdded ? (
                              <>
                                <button className="btn2" onClick={d.add}>
                                  {"Add checklist to "}
                                  {d.who}'s to-dos
                                </button>
                              </>
                            ) : null}
                            {d.added ? (
                              <>
                                <span className="chip" style={{ background: "#dcfce7", color: "#166534" }}>
                                  {"✓ On "}
                                  {d.who}'s list
                                </span>
                              </>
                            ) : null}
                          </td>
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="sbSec" style={{ marginTop: "10px" }}>
              <div className="sbSecH">
                <div>
                  <h2 className="h2" style={{ margin: "0", fontSize: "26px" }}>
                    Files and mileage
                  </h2>
                  <div className="sbWhat">
                    What Sabo does: fills in a mileage trip from every show on the calendar for you to confirm, and
                    files the year-end mileage export with the Schultz Tax package. The files and the log live in the
                    Operations hub.
                  </div>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button className="btn" onClick={v.sbGoMiles}>
                    Open the mileage log
                  </button>
                  <button className="btn2" onClick={v.sbGoDocs}>
                    Open company files
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : null}
        {/* BACKEND (Whatnot groundwork only, do not build the integration yet):
     - listings table already has a channel column ('ebay' now, 'whatnot' later). Same draft fields are reused.
     - Whatnot's seller API was a closed beta in the concept doc: confirm access before any work. Fallback = CSV export in Whatnot's bulk upload format.
     - Until then: partner lists by hand in the Whatnot app, then sets the card to Listed with Assigned to = Whatnot. */}
        {v.sbWn ? <WhatnotTab v={v} /> : null}
      </main>
    </>
  );
}
