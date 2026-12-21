// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Closing soon: eBay auctions ending soon that match our watch list, plus deal alert rules.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function ClosingSoonTab({ v }: ViewProps) {
  return (
    <>
      {/* BACKEND (my deal alerts): GET/PUT /me/deal-alert-rule. Rules and send logic are in the DEAL ALERT RULES note in saboVals(). Phone verify = POST /me/phone/verify (code by SMS). */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", fontSize: "12px", color: "var(--muted)" }}>
          {(v.sbRuleSummary ?? []).map((r: Item, rIndex: number) => (
            <Fragment key={rIndex}>
              <span>
                <b style={{ color: "var(--text)" }}>{r.w}:</b> {r.txt}
              </span>
            </Fragment>
          ))}
        </div>
        <button className="btn2" onClick={v.sbToggleRules}>
          {v.sbRulesBtn}
        </button>
      </div>
      {v.sbRulesOpen ? (
        <>
          <div className="card fadeIn" style={{ display: "grid", gap: "14px", border: "2px solid #1f4fd1" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
              <div>
                <div className="lbl">
                  {"My deal alerts · "}
                  {v.sbRuleWho}
                </div>
                <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "2px" }}>
                  Sabo only pings you for deals in your price range, at the times you pick. Each stage checks again that
                  it is still a deal.
                </div>
              </div>
              <button className="btn2" onClick={v.sbRuleToggle} aria-pressed={v.sbRuleOn}>
                {"Alerts: "}
                {v.sbRuleOnLabel}
              </button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "12px" }}>
              <label>
                <span className="lbl">Current bid from ($)</span>
                <input className="in" value={v.sbRuleMin ?? ""} onChange={v.sbSetMin} placeholder="100" />
              </label>
              <label>
                <span className="lbl">Up to ($)</span>
                <input className="in" value={v.sbRuleMax ?? ""} onChange={v.sbSetMax} placeholder="200" />
              </label>
            </div>
            <div>
              <div className="lbl">When to tell me</div>
              <div style={{ display: "grid", gap: "8px", marginTop: "8px" }}>
                {(v.sbStages ?? []).map((x: Item, xIndex: number) => (
                  <Fragment key={xIndex}>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      <select className="in" style={{ width: "210px" }} value={x.m ?? ""} onChange={x.setM}>
                        <option value="60">60 min before it ends</option>
                        <option value="30">30 min before it ends</option>
                        <option value="15">15 min before it ends</option>
                        <option value="10">10 min before it ends</option>
                        <option value="5">5 min before it ends</option>
                      </select>
                      {(x.vias ?? []).map((vItem: Item, vItemIndex: number) => (
                        <Fragment key={vItemIndex}>
                          <button
                            className={vItem.cls}
                            aria-pressed={vItem.on}
                            onClick={vItem.go}
                            style={{ padding: "8px 12px" }}
                          >
                            {vItem.l}
                          </button>
                        </Fragment>
                      ))}
                      {x.canDel ? (
                        <>
                          <button className="acctLink" onClick={x.del}>
                            Remove
                          </button>
                        </>
                      ) : null}
                    </div>
                  </Fragment>
                ))}
              </div>
              {v.sbCanAddStage ? (
                <>
                  <button className="acctLink" style={{ marginTop: "8px" }} onClick={v.sbAddStage}>
                    + Add another reminder
                  </button>
                </>
              ) : null}
            </div>
            {v.sbHasPush ? (
              <>
                <div style={{ display: "grid", gap: "10px" }}>
                  <div className="lbl">Phone alerts (free, no texting)</div>
                  {v.sbNoDevice ? (
                    <>
                      <div className="acctWarn">
                        Phone alerts are not on yet. Until they are, Sabo shows these in the app only.
                      </div>
                    </>
                  ) : null}
                  {v.sbHasDevice ? (
                    <>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {(v.sbDevices ?? []).map((d: Item, dIndex: number) => (
                          <Fragment key={dIndex}>
                            <span className="chip" style={{ background: "#dcfce7", color: "#166534" }}>
                              {"📱 "}
                              {d.d}{" "}
                              <button
                                className="acctLink"
                                style={{ marginLeft: "6px", fontSize: "12px" }}
                                onClick={d.off}
                              >
                                turn off
                              </button>
                            </span>
                          </Fragment>
                        ))}
                      </div>
                    </>
                  ) : null}
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button className="btn" onClick={v.sbPushOn}>
                      Turn on phone alerts on this device
                    </button>
                    <button className="btn2" onClick={v.sbPushTest}>
                      Send a test alert
                    </button>
                  </div>
                  <div style={{ fontSize: "13px", lineHeight: "1.6", color: "var(--muted2)" }}>
                    <b>iPhone:</b>
                    {
                      ' open CARDLOT in Safari, tap Share, then "Add to Home Screen". Open CARDLOT from that icon and tap the button above. '
                    }
                    <b>Android:</b>
                    {" tap the button in Chrome and allow notifications."}
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(160px, 220px))",
                      gap: "12px",
                    }}
                  >
                    <label>
                      <span className="lbl">Quiet from</span>
                      <input className="in" type="time" value={v.sbQFrom ?? ""} onChange={v.sbSetQFrom} />
                    </label>
                    <label>
                      <span className="lbl">Until</span>
                      <input className="in" type="time" value={v.sbQTo ?? ""} onChange={v.sbSetQTo} />
                    </label>
                  </div>
                  <div>
                    <div className="lbl">What it looks like on your phone</div>
                    <div
                      style={{
                        marginTop: "6px",
                        maxWidth: "420px",
                        background: "rgba(245,245,247,.96)",
                        color: "#111",
                        borderRadius: "14px",
                        padding: "10px 12px",
                        fontSize: "13px",
                        lineHeight: "1.4",
                        boxShadow: "0 6px 18px rgba(0,0,0,.15)",
                        display: "grid",
                        gridTemplateColumns: "28px 1fr",
                        gap: "10px",
                      }}
                    >
                      <div
                        style={{
                          width: "28px",
                          height: "28px",
                          borderRadius: "7px",
                          background: "#0a1f44",
                          color: "#fff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          font: "700 12px Inter",
                        }}
                      >
                        CL
                      </div>
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <b>CARDLOT · Sabo deal</b>
                          <span style={{ color: "#6b7280", fontSize: "12px" }}>now</span>
                        </div>
                        <div>{v.sbSample}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button className="btn2" onClick={v.sbToggleRules}>
                Cancel
              </button>
              <button className="btn" onClick={v.sbSaveRule}>
                Save my alerts
              </button>
            </div>
          </div>
        </>
      ) : null}
      <div style={{ fontSize: "13px", color: "var(--muted2)" }}>
        eBay auctions ending in the next 30 minutes for cards on our watch list, priced under what they sell for. Sabo
        checks every 5 minutes and never bids. You decide and bid on eBay.
      </div>
      <div style={{ display: "grid", gap: "12px" }}>
        {(v.sbDealRows ?? []).map((d: Item, dIndex: number) => (
          <Fragment key={dIndex}>
            <div
              className="card"
              style={{
                display: "grid",
                gridTemplateColumns: "90px minmax(0, 1fr) auto",
                gap: "14px",
                alignItems: "center",
              }}
            >
              <div
                data-picture-slot
                style={{
                  width: "90px",
                  aspectRatio: "5 / 7",
                  background: "var(--track)",
                  borderRadius: "6px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "11px",
                  color: "var(--muted)",
                }}
              >
                eBay photo
              </div>
              <div style={{ display: "grid", gap: "4px", minWidth: "0" }}>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                  <span className="chip" style={{ background: d.tagBg, color: d.tagFg }}>
                    {d.tag}
                  </span>
                  {d.hot ? (
                    <>
                      <span className="chip" style={{ background: "#fee2e2", color: "#991b1b" }}>
                        {"⏱ ends in "}
                        {d.mins}
                      </span>
                    </>
                  ) : null}
                  {d.watching ? (
                    <>
                      <span className="chip" style={{ background: "#dbeafe", color: "#1e40af" }}>
                        👀 Watching
                      </span>
                    </>
                  ) : null}
                  {d.mine ? (
                    <>
                      <span className="chip" style={{ background: "#ede9fe", color: "#5b21b6" }}>
                        {"🔔 "}
                        {d.mineText}
                      </span>
                    </>
                  ) : null}
                </div>
                <div style={{ fontWeight: "700", fontSize: "15px" }}>{d.t}</div>
                <div style={{ fontSize: "13px", color: "var(--muted)" }}>
                  {d.cond}
                  {" · "}
                  {d.bids}
                  {" · ends in "}
                  {d.mins}
                </div>
                <div style={{ fontSize: "13px" }}>
                  {"Current bid "}
                  <b>{d.bid}</b>
                  {" + "}
                  {d.ship}
                  {" shipping = "}
                  <b>{d.all}</b>
                  {" · sold median "}
                  <b>{d.market}</b>
                  {" ("}
                  {d.n}
                  {") · "}
                  <span style={{ color: "#15803d", fontWeight: "700" }}>
                    {"bid up to "}
                    {d.maxBid}
                  </span>
                </div>
              </div>
              <div style={{ display: "grid", gap: "6px" }}>
                <button className="btn" onClick={d.open} style={{ whiteSpace: "nowrap" }}>
                  Open on eBay
                </button>
                {d.notWatching ? (
                  <>
                    <button className="btn2" onClick={d.watch}>
                      I'm on it
                    </button>
                  </>
                ) : null}
                <button className="btn2" onClick={d.skip}>
                  Skip
                </button>
              </div>
            </div>
          </Fragment>
        ))}
      </div>
      {v.sbNoDeals ? (
        <>
          <div className="card" style={{ textAlign: "center", color: "var(--muted)" }}>
            No deals closing right now. Sabo will notify everyone when one shows up.
          </div>
        </>
      ) : null}
      <div style={{ fontSize: "12px", color: "var(--muted)" }}>
        Most to pay = sold median minus 15% fees, 30% margin, $0.75 supplies and the shipping we pay. Good deal = total
        is 15% or more under that.
      </div>
    </>
  );
}
