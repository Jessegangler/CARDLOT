// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Performance: KPIs, monthly bars, donut, needs-attention rules, fees.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";
import { PurchasesSummary } from "./purchases/PurchasesSummary";

export function PerformanceView({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", flex: "1" }}>
        <aside
          style={{
            flex: "1 1 220px",
            maxWidth: "260px",
            background: "var(--card)",
            borderRight: "1px solid var(--line)",
            padding: "18px 12px",
            boxSizing: "border-box",
          }}
        >
          <div className="lbl" style={{ padding: "0 14px 10px" }}>
            Performance
          </div>
          <button className="sp spOn">Overview</button>
          <button className="sp">Sales and profit (later)</button>
          <button className="sp">Fees and expenses (later)</button>
          <button className="sp">Channels (later)</button>
          <button className="sp">Lots and collections (later)</button>
          <button className="sp">Marketing: eBay, Whatnot, YouTube (later)</button>
          <button className="sp">Goals and quotas (later)</button>
        </aside>
        <main
          style={{
            flex: "999 1 560px",
            minWidth: "0",
            padding: "24px",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-end",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <div style={{ color: "var(--accent)", font: "700 12px Inter", letterSpacing: ".14em" }}>
                CARDLOT SCOREBOARD
              </div>
              <h1 className="h2" style={{ fontSize: "40px", fontStyle: "italic" }}>
                Performance
              </h1>
              <div style={{ fontSize: "13px", color: "var(--muted)" }}>
                Sample numbers. Every tile, bar and slice can be clicked.
              </div>
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {(v.pPeriods ?? []).map((p: Item, pIndex: number) => (
                <Fragment key={pIndex}>
                  <button className={p.cls} onClick={p.go}>
                    {p.l}
                  </button>
                </Fragment>
              ))}
            </div>
          </div>
          <div className="card" style={{ padding: "12px 14px", display: "grid", gap: "8px" }}>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              <span className="lbl" style={{ width: "92px" }}>
                Lot
              </span>
              {(v.pLotChips ?? []).map((c: Item, cIndex: number) => (
                <Fragment key={cIndex}>
                  <button onClick={c.go} aria-pressed={c.on} style={css(c.style)}>
                    {c.l}
                  </button>
                </Fragment>
              ))}
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              <span className="lbl" style={{ width: "92px" }}>
                Channel
              </span>
              {(v.pChChips ?? []).map((c: Item, cIndex: number) => (
                <Fragment key={cIndex}>
                  <button onClick={c.go} aria-pressed={c.on} style={css(c.style)}>
                    {c.l}
                  </button>
                </Fragment>
              ))}
              <span className="lbl" style={{ marginLeft: "12px" }}>
                Sport
              </span>
              {(v.pSpChips ?? []).map((c: Item, cIndex: number) => (
                <Fragment key={cIndex}>
                  <button onClick={c.go} aria-pressed={c.on} style={css(c.style)}>
                    {c.l}
                  </button>
                </Fragment>
              ))}
            </div>
            {v.pFiltered ? (
              <>
                <div style={{ fontSize: "13px", color: "var(--accent)" }}>
                  {"Showing "}
                  {v.pFilterText}
                  {" · "}
                  <button
                    onClick={v.pClear}
                    style={{
                      background: "none",
                      border: "0",
                      color: "#d7263d",
                      font: "700 13px Inter",
                      cursor: "pointer",
                      padding: "0",
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              </>
            ) : null}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px" }}>
            {/* BACKEND (KPI tiles): sales = sum(sale.price+shipping); profit = sales − COGS − fees − labels − expenses; tx = count(sales); avg = sales/tx; margin = profit/sales; days = avg(sold_date − listed_date); fees = sum(fee lines). Delta = same metric for the previous equal period. */}
            {(v.pKpis ?? []).map((k: Item, kIndex: number) => (
              <Fragment key={kIndex}>
                <button onClick={k.go} aria-pressed={k.on} style={css(k.style)}>
                  <div style={{ font: "700 11px Inter", letterSpacing: ".08em", color: "var(--muted)" }}>{k.l}</div>
                  <div
                    style={{
                      font: "400 36px 'Bebas Neue', Impact, sans-serif",
                      lineHeight: "1.05",
                      color: "var(--ink)",
                    }}
                  >
                    {k.v}
                  </div>
                  <div style={{ font: "700 12px Inter", color: k.dc }}>{k.d}</div>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>{k.hint}</div>
                </button>
              </Fragment>
            ))}
          </div>
          {/* BACKEND (insight bar): GET /insights/top -> rule-based first (biggest change vs last period, quota gap); later an AI summary (S.A.B.O.). */}
          {v.pInsight ? (
            <>
              <div
                style={{
                  background: "#0a1f44",
                  color: "#fff",
                  borderRadius: "12px",
                  padding: "12px 16px",
                  display: "flex",
                  gap: "12px",
                  alignItems: "center",
                  borderLeft: "6px solid #ff5a6a",
                }}
              >
                <span
                  style={{
                    font: "400 22px 'Bebas Neue', Impact, sans-serif",
                    letterSpacing: ".06em",
                    color: "#ff5a6a",
                  }}
                >
                  Insight
                </span>
                <span style={{ fontSize: "14px", lineHeight: "1.5" }}>{v.pInsight}</span>
              </div>
            </>
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))",
              gap: "18px",
              alignItems: "start",
            }}
          >
            <section className="card">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "8px",
                  flexWrap: "wrap",
                }}
              >
                <div className="lbl">
                  {v.pChartTitle}
                  {" by month"}
                </div>
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>Click a bar to see the sales inside it</div>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: "14px",
                  height: "230px",
                  marginTop: "16px",
                  padding: "0 4px",
                  borderBottom: "2px solid var(--ink)",
                }}
              >
                {/* BACKEND (monthly bars): GET /analytics/by-month?metric -> [{month, value}]. Click a bar = GET /sales?month to list the sales inside it; hovering a sale highlights its share (value/bar total). */}
                {(v.pBars ?? []).map((b: Item, bIndex: number) => (
                  <Fragment key={bIndex}>
                    <button
                      onClick={b.go}
                      aria-label={b.aria}
                      style={{
                        flex: "1",
                        height: "100%",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "flex-end",
                        alignItems: "stretch",
                        background: "none",
                        border: "0",
                        padding: "0",
                        cursor: "pointer",
                        gap: "4px",
                      }}
                    >
                      <span style={{ font: "700 12px Inter", color: "var(--ink)", textAlign: "center" }}>{b.v}</span>
                      <span
                        style={{
                          position: "relative",
                          height: b.h,
                          background: b.bg,
                          borderRadius: "6px 6px 0 0",
                          boxShadow: b.shadow,
                          transition: "height .35s cubic-bezier(.2,.9,.25,1), background .2s",
                          overflow: "hidden",
                        }}
                      >
                        <span
                          style={{
                            position: "absolute",
                            left: "0",
                            right: "0",
                            bottom: "0",
                            height: b.hl,
                            background: "#ffd23f",
                            boxShadow: "0 0 14px #ffd23f",
                            transition: "height .15s ease-out",
                          }}
                        ></span>
                      </span>
                    </button>
                  </Fragment>
                ))}
              </div>
              <div style={{ display: "flex", gap: "14px", padding: "6px 4px 0" }}>
                {(v.pBars ?? []).map((b: Item, bIndex: number) => (
                  <Fragment key={bIndex}>
                    <span
                      style={{
                        flex: "1",
                        textAlign: "center",
                        font: "400 18px 'Bebas Neue', Impact, sans-serif",
                        letterSpacing: ".06em",
                        color: b.lc,
                      }}
                    >
                      {b.m}
                    </span>
                  </Fragment>
                ))}
              </div>
              {v.pDrawer ? (
                <>
                  <div
                    className="fadeIn"
                    style={{ marginTop: "14px", borderTop: "3px solid #d7263d", paddingTop: "10px" }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <div
                        style={{
                          font: "400 22px 'Bebas Neue', Impact, sans-serif",
                          letterSpacing: ".04em",
                          color: "var(--ink)",
                        }}
                      >
                        {v.pDrawerTitle}
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                        Hover a sale to light up its share of the bar. Tick sales to compare a group.
                      </div>
                    </div>
                    {v.pPickText ? (
                      <>
                        <div
                          style={{
                            background: "#fff8db",
                            border: "1px solid #f2cf3d",
                            borderRadius: "8px",
                            padding: "6px 10px",
                            fontSize: "13px",
                            marginTop: "6px",
                          }}
                        >
                          {v.pPickText}
                        </div>
                      </>
                    ) : null}
                    <div style={{ maxHeight: "320px", overflowY: "auto", marginTop: "6px" }}>
                      {(v.pRows ?? []).map((r: Item, rIndex: number) => (
                        <Fragment key={rIndex}>
                          <div
                            onMouseEnter={r.enter}
                            onMouseLeave={r.leave}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "26px 34px minmax(0, 1fr) auto",
                              gap: "10px",
                              alignItems: "center",
                              padding: "7px 6px",
                              borderRadius: "8px",
                              background: r.bg,
                              transition: "background .12s",
                            }}
                          >
                            <input
                              type="checkbox"
                              aria-label="Pick this sale"
                              onChange={r.pick}
                              style={{ width: "18px", height: "18px" }}
                            />
                            <span
                              style={{
                                width: "30px",
                                height: "42px",
                                borderRadius: "4px",
                                background: r.grad,
                                boxShadow: "0 2px 5px rgba(0,0,0,.25)",
                              }}
                            ></span>
                            <div style={{ minWidth: "0" }}>
                              <div
                                style={{
                                  fontSize: "13px",
                                  fontWeight: "600",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {r.title}
                              </div>
                              <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                                {r.date}
                                {" · "}
                                {r.ch}
                                {" · "}
                                {r.lot}
                              </div>
                            </div>
                            <div style={{ textAlign: "right" }}>
                              <div style={{ font: "700 13px Inter" }}>{r.main}</div>
                              <div style={{ fontSize: "11px", color: "var(--muted)" }}>{r.sub}</div>
                            </div>
                          </div>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
            </section>
            <section className="card">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  flexWrap: "wrap",
                }}
              >
                <div className="lbl">
                  {v.pChartTitle}
                  {" split by"}
                </div>
                <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                  {(v.pDims ?? []).map((d: Item, dIndex: number) => (
                    <Fragment key={dIndex}>
                      <button onClick={d.go} aria-pressed={d.on} style={css(d.style)}>
                        {d.l}
                      </button>
                    </Fragment>
                  ))}
                </div>
              </div>
              <div style={{ display: "flex", gap: "18px", alignItems: "center", flexWrap: "wrap", marginTop: "12px" }}>
                {/* BACKEND (donut): GET /analytics/breakdown?dim=sport|team|channel|lot -> [{key, value}]. Click a slice sets that filter for the whole page. */}
                <svg viewBox="0 0 220 220" width="220" height="220" role="img" aria-label="Donut chart">
                  {(v.pSlices ?? []).map((sl: Item, slIndex: number) => (
                    <Fragment key={slIndex}>
                      <path
                        d={sl.d}
                        fill={sl.c}
                        stroke="#fff"
                        strokeWidth="2"
                        style={{ cursor: "pointer", transition: "opacity .15s", opacity: sl.op }}
                        onMouseEnter={sl.enter}
                        onMouseLeave={sl.leave}
                        onClick={sl.go}
                      ></path>
                    </Fragment>
                  ))}
                  <text x="110" y="100" textAnchor="middle" style={{ font: "700 12px Inter", fill: "var(--muted)" }}>
                    {v.pCenterL}
                  </text>
                  <text
                    x="110"
                    y="128"
                    textAnchor="middle"
                    style={{ font: "400 30px 'Bebas Neue', Impact, sans-serif", fill: "var(--ink)" }}
                  >
                    {v.pCenterV}
                  </text>
                  <text x="110" y="148" textAnchor="middle" style={{ font: "700 12px Inter", fill: "#d7263d" }}>
                    {v.pCenterP}
                  </text>
                </svg>
                <div style={{ flex: "1", minWidth: "160px", display: "grid", gap: "4px" }}>
                  {(v.pSlices ?? []).map((sl: Item, slIndex: number) => (
                    <Fragment key={slIndex}>
                      <button
                        onMouseEnter={sl.enter}
                        onMouseLeave={sl.leave}
                        onClick={sl.go}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: "8px",
                          alignItems: "center",
                          background: sl.rowBg,
                          border: "0",
                          borderRadius: "6px",
                          padding: "6px 8px",
                          cursor: "pointer",
                          font: "13px Inter",
                          color: "var(--text)",
                          textAlign: "left",
                        }}
                      >
                        <span>
                          <span
                            style={{
                              display: "inline-block",
                              width: "10px",
                              height: "10px",
                              borderRadius: "3px",
                              background: sl.c,
                              marginRight: "6px",
                            }}
                          ></span>
                          {sl.l}
                        </span>
                        <b>{sl.pct}</b>
                      </button>
                    </Fragment>
                  ))}
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "4px" }}>{v.pDimHint}</div>
                </div>
              </div>
            </section>
            <section className="card" style={{ borderTop: "5px solid #d7263d" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <div className="lbl" style={{ color: "#d7263d" }}>
                  Needs attention
                </div>
                <span className="chip" style={{ background: "#fee2e2", color: "#991b1b" }}>
                  {v.pAttnCount}
                  {" open"}
                </span>
              </div>
              {/* BACKEND (needs attention): nightly job rules: behind quota (goals table), listed 30+ days with no sale (cards.listed_date), lot payback % (lots: sum sold profit / lot cost), fee change vs last month. 'Send note now' = POST /notes. */}
              {(v.pAttn ?? []).map((a: Item, aIndex: number) => (
                <Fragment key={aIndex}>
                  <div style={{ borderTop: "1px solid var(--track)", padding: "10px 0", display: "grid", gap: "6px" }}>
                    <div style={{ fontSize: "14px", lineHeight: "1.45" }}>
                      <b>{a.t}</b> {a.s}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ fontSize: "12px", color: "#8a4b00" }}>
                        {"⏱ "}
                        {a.auto}
                      </span>
                      <button
                        className="btn2"
                        onClick={a.go}
                        style={{ minHeight: "34px", padding: "4px 10px", fontSize: "13px" }}
                      >
                        {a.btn}
                      </button>
                    </div>
                  </div>
                </Fragment>
              ))}
            </section>
            <section className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <div className="lbl">
                  {"Fees and expenses, "}
                  {v.pPeriodName}
                </div>
                <span style={{ font: "400 28px 'Bebas Neue', Impact, sans-serif", color: "var(--ink)" }}>
                  {v.pFeeTotal}
                </span>
              </div>
              <div style={{ fontSize: "12px", color: "var(--muted)" }}>{v.pFeeNote}</div>
              {/* BACKEND (fees and expenses): GET /analytics/expenses?from&to -> sum of journal_lines by expense account (6041, 6042, 5300, 6160, supplies, 6440 mileage) with month-by-month rows. */}
              {(v.pFees ?? []).map((f: Item, fIndex: number) => (
                <Fragment key={fIndex}>
                  <div style={{ borderTop: "1px solid var(--track)" }}>
                    <button
                      onClick={f.go}
                      style={{
                        width: "100%",
                        display: "grid",
                        gridTemplateColumns: "minmax(0, 1fr) 90px 70px 16px",
                        gap: "10px",
                        alignItems: "center",
                        background: "none",
                        border: "0",
                        padding: "9px 0",
                        cursor: "pointer",
                        font: "13px Inter",
                        color: "var(--text)",
                        textAlign: "left",
                      }}
                    >
                      <span>{f.l}</span>
                      <span style={{ background: "var(--track)", borderRadius: "4px", height: "8px" }}>
                        <span
                          style={{ display: "block", background: f.c, height: "8px", borderRadius: "4px", width: f.w }}
                        ></span>
                      </span>
                      <b style={{ textAlign: "right" }}>{f.v}</b>
                      <span>{f.arrow}</span>
                    </button>
                    {f.open ? (
                      <>
                        <div
                          className="fadeIn"
                          style={{ display: "flex", gap: "6px", flexWrap: "wrap", padding: "0 0 10px" }}
                        >
                          {(f.months ?? []).map((fm: Item, fmIndex: number) => (
                            <Fragment key={fmIndex}>
                              <span className="chip" style={{ background: "var(--soft)", color: "var(--ink)" }}>
                                {fm.t}
                              </span>
                            </Fragment>
                          ))}
                          <span style={{ fontSize: "12px", color: "var(--muted)", width: "100%" }}>{f.note}</span>
                        </div>
                      </>
                    ) : null}
                  </div>
                </Fragment>
              ))}
            </section>
          </div>
          <PurchasesSummary />
          <section className="card" style={{ background: "var(--soft)" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                flexWrap: "wrap",
                gap: "8px",
              }}
            >
              <div className="lbl">Outside analytics</div>
              <span className="chip" style={{ background: "#fdecd3", color: "#8a4b00" }}>
                Sample numbers · connects to eBay, Whatnot and YouTube later
              </span>
            </div>
            {/* BACKEND (outside analytics): later integrations: eBay Analytics API (impressions, CTR), Whatnot stream stats, YouTube Data API. Store daily snapshots in marketing_metrics. */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: "12px",
                marginTop: "10px",
              }}
            >
              {(v.pExt ?? []).map((x: Item, xIndex: number) => (
                <Fragment key={xIndex}>
                  <div
                    style={{
                      background: "var(--card)",
                      border: "1px solid var(--line)",
                      borderRadius: "10px",
                      padding: "12px",
                      borderLeft: `5px solid ${x.c}`,
                    }}
                  >
                    <div style={{ font: "700 11px Inter", letterSpacing: ".06em", color: "var(--muted)" }}>
                      {x.src}
                      {" · "}
                      {x.l}
                    </div>
                    <div style={{ font: "400 30px 'Bebas Neue', Impact, sans-serif", color: "var(--ink)" }}>{x.v}</div>
                    <div style={{ font: "700 12px Inter", color: x.dc }}>{x.d}</div>
                  </div>
                </Fragment>
              ))}
            </div>
          </section>
        </main>
      </div>
    </>
  );
}
