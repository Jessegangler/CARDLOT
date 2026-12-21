// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Reports: P&L, Balance Sheet, Journal Report, Account Transactions and the rest (B9 C).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";

export function ReportsView({ v }: ViewProps) {
  return (
    <>
      {/* BACKEND: GET /reports/:key?from&to&compare=prev -> rows from posted journal_lines (cash basis, B10 A). Each account row links to GET /reports/:key/drill?account&from&to.
     Export: GET /reports/:key.xlsx|.pdf|.csv in Xero's titles and columns (B11 B). All 14 reports: B9 C. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(190px, 220px) minmax(0, 1fr)",
          gap: "14px",
          alignItems: "start",
        }}
      >
        <div className="card" style={{ padding: "8px" }}>
          {(v.bkRepGroups ?? []).map((g: Item, gIndex: number) => (
            <Fragment key={gIndex}>
              <div
                style={{
                  fontSize: "11px",
                  fontWeight: "700",
                  color: "var(--muted)",
                  padding: "8px 10px 2px",
                  textTransform: "uppercase",
                }}
              >
                {g.g}
              </div>
              {(g.list ?? []).map((r: Item, rIndex: number) => (
                <Fragment key={rIndex}>
                  <button className={r.cls} onClick={r.go}>
                    {r.l}
                  </button>
                </Fragment>
              ))}
            </Fragment>
          ))}
          <div style={{ padding: "8px 10px", fontSize: "11px", color: "var(--muted)" }}>
            {"14 reports "}
            <span className="fc">B9 C</span>
          </div>
        </div>
        <section className="card" style={{ display: "grid", gap: "10px" }}>
          <div
            style={{
              display: "flex",
              gap: "6px",
              flexWrap: "wrap",
              alignItems: "center",
              borderBottom: "1px solid var(--line)",
              paddingBottom: "10px",
            }}
          >
            <span style={{ fontSize: "12px", fontWeight: "600" }}>Date range</span>
            {(v.bkPers ?? []).map((p: Item, pIndex: number) => (
              <Fragment key={pIndex}>
                <button className={p.cls} onClick={p.go}>
                  {p.l}
                </button>
              </Fragment>
            ))}
            <button className="btn2" onClick={v.bkToggleCmp}>
              {v.bkCmpLabel}
            </button>
            <span style={{ flex: "1" }}></span>
            <button className="btn2" onClick={v.bkExport}>
              Export ▾
            </button>
          </div>
          {v.bkJrMode ? (
            <>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <input
                  className="in"
                  style={{ minHeight: "32px", padding: "6px 10px" }}
                  value={v.bkJq ?? ""}
                  onChange={v.bkSetJq}
                  placeholder="Search by journal ID, narration, account code or name"
                />
                <span style={{ fontSize: "12px", color: "var(--muted)", whiteSpace: "nowrap" }}>
                  Real data from your Xero export
                </span>
              </div>
            </>
          ) : null}
          {v.bkAtMode ? (
            <>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", position: "relative" }}>
                <span style={{ fontSize: "12px", fontWeight: "600" }}>Account</span>
                <button className="btn2" onClick={v.bkAtToggle}>
                  {v.bkAtName}
                  {" ▾"}
                </button>
                {v.bkAtDropOpen ? (
                  <>
                    <div className="xDrop" style={{ left: "64px", maxHeight: "320px", overflowY: "auto" }}>
                      {(v.bkAtAccList ?? []).map((a: Item, aIndex: number) => (
                        <Fragment key={aIndex}>
                          <button onClick={a.go}>{a.l}</button>
                        </Fragment>
                      ))}
                    </div>
                  </>
                ) : null}
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>Real data from your Xero export</span>
              </div>
            </>
          ) : null}
          <div style={{ textAlign: "center", padding: "6px 0" }}>
            <div style={{ font: "600 20px Inter" }}>{v.bkRepName}</div>
            <div style={{ fontSize: "13px" }}>JLJCARDLOT LLC</div>
            <div style={{ fontSize: "13px", color: "var(--muted)" }}>
              {"For the period "}
              {v.bkRepPer}
            </div>
          </div>
          {/* Journal Report in Xero's columns. BACKEND: GET /reports/journal?from&to&q&page (journal_entries + journal_lines). */}
          {v.bkJrMode ? (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="xRep">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Account Code</th>
                      <th>Account</th>
                      <th className="num">Debit</th>
                      <th className="num">Credit</th>
                      <th>Posted Date</th>
                      <th>Posted By</th>
                    </tr>
                  </thead>
                  {(v.bkJrList ?? []).map((j: Item, jIndex: number) => (
                    <Fragment key={jIndex}>
                      <tbody>
                        <tr className="xHead">
                          <td colSpan={7}>{j.head}</td>
                        </tr>
                        {(j.lines ?? []).map((l: Item, lIndex: number) => (
                          <Fragment key={lIndex}>
                            <tr>
                              <td>{l.d}</td>
                              <td>{l.code}</td>
                              <td>{l.acc}</td>
                              <td className="num">{l.dr}</td>
                              <td className="num">{l.cr}</td>
                              <td>{l.pd}</td>
                              <td>{l.by}</td>
                            </tr>
                          </Fragment>
                        ))}
                        <tr className="xTot">
                          <td colSpan={3}>Total</td>
                          <td className="num">{j.dt}</td>
                          <td className="num">{j.ct}</td>
                          <td colSpan={2}></td>
                        </tr>
                      </tbody>
                    </Fragment>
                  ))}
                </table>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: "12px",
                  color: "var(--muted)",
                }}
              >
                <span>{v.bkJrInfo}</span>
                <span style={{ display: "flex", gap: "6px" }}>
                  <button className="btn2" onClick={v.bkJrPrev}>
                    ‹ Previous
                  </button>
                  <button className="btn2" onClick={v.bkJrNext}>
                    Next ›
                  </button>
                </span>
              </div>
            </>
          ) : null}
          {/* Account Transactions in Xero's columns. BACKEND: GET /reports/account-transactions?account&from&to. Running balance is computed (Xero's export holds formulas). */}
          {v.bkAtMode ? (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="xRep">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Contact</th>
                      <th>Description</th>
                      <th>Reference</th>
                      <th className="num">Debit</th>
                      <th className="num">Credit</th>
                      <th className="num">Running Balance</th>
                      <th>Related account</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="xHead">
                      <td colSpan={8}>{v.bkAtName}</td>
                    </tr>
                    <tr>
                      <td colSpan={6}>Opening Balance</td>
                      <td className="num">{v.bkAtOpenBal}</td>
                      <td></td>
                    </tr>
                    {(v.bkAtRows ?? []).map((r: Item, rIndex: number) => (
                      <Fragment key={rIndex}>
                        <tr>
                          <td style={{ whiteSpace: "nowrap" }}>{r.d}</td>
                          <td>{r.ct}</td>
                          <td>{r.ds}</td>
                          <td>{r.rf}</td>
                          <td className="num">{r.dr}</td>
                          <td className="num">{r.cr}</td>
                          <td className="num">{r.bal}</td>
                          <td style={{ fontSize: "11px", color: "var(--muted)" }}>{r.rel}</td>
                        </tr>
                      </Fragment>
                    ))}
                    <tr className="xTot">
                      <td colSpan={4}>
                        {"Total "}
                        {v.bkAtName}
                      </td>
                      <td className="num">{v.bkAtTotDr}</td>
                      <td className="num">{v.bkAtTotCr}</td>
                      <td className="num">{v.bkAtClose}</td>
                      <td></td>
                    </tr>
                    <tr className="xTot">
                      <td colSpan={6}>Closing Balance</td>
                      <td className="num">{v.bkAtClose}</td>
                      <td></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
          {v.bkRepHas ? (
            <>
              <div style={{ overflowX: "auto" }}>
                <table className="acctRep">
                  <thead>
                    <tr>
                      <th></th>
                      <th className="num">{v.bkColA}</th>
                      {v.bkShowB ? (
                        <>
                          <th className="num">{v.bkColB}</th>
                        </>
                      ) : null}
                      {v.bkShowD ? (
                        <>
                          <th className="num">{v.bkColD}</th>
                        </>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {(v.bkRows2 ?? []).map((r: Item, rIndex: number) => (
                      <Fragment key={rIndex}>
                        <tr>
                          <td style={{ fontWeight: r.bold, paddingLeft: r.ind, ...css(r.tb) }}>
                            {r.click ? (
                              <>
                                <button className="acctLink" onClick={r.go}>
                                  {r.k}
                                </button>
                              </>
                            ) : null}
                            {r.plain ? <>{r.k}</> : null}
                            {r.hasSub ? (
                              <>
                                <div style={{ fontSize: "11px", fontWeight: "400", color: "var(--muted)" }}>
                                  {r.sub}
                                </div>
                              </>
                            ) : null}
                            {(r.drill ?? []).map((d: Item, dIndex: number) => (
                              <Fragment key={dIndex}>
                                <div style={{ fontSize: "11px", color: "var(--muted2)", padding: "2px 0 0 12px" }}>
                                  {d.d}
                                  {" · "}
                                  {d.r}
                                  {" · "}
                                  {d.ct}
                                  {" · "}
                                  {d.a}
                                </div>
                              </Fragment>
                            ))}
                          </td>
                          <td className="num" style={{ fontWeight: r.bold, ...css(r.tb) }}>
                            {r.v}
                          </td>
                          {v.bkShowB ? (
                            <>
                              <td className="num" style={{ fontWeight: r.bold, ...css(r.tb) }}>
                                {r.c}
                              </td>
                            </>
                          ) : null}
                          {v.bkShowD ? (
                            <>
                              <td className="num" style={css(r.tb)}>
                                {r.d}
                              </td>
                            </>
                          ) : null}
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                Profit and Loss: click an account to see the transactions behind it. Journal Report shows every journal,
                newest first, including Xero history once imported.
              </div>
            </>
          ) : null}
          {v.bkRepNone ? (
            <>
              <div style={{ padding: "24px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>
                Same columns as Xero's version of this report. Sample rows are filled in for Profit and Loss, Balance
                Sheet, COGS by card and Partner capital.
              </div>
            </>
          ) : null}
        </section>
      </div>
    </>
  );
}
