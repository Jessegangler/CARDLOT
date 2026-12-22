// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Card details, with the Sabo "Sell on eBay" draft (7b).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";
import { useClickAway } from "../../lib/useClickAway";

export function CardDetailsModal({ v }: ViewProps) {
  const sportPicker = useClickAway(v.sportPickOpen, v.closeSportPick);
  return (
    <>
      <div
        style={{
          position: "fixed",
          inset: "0",
          background: "rgba(20,26,43,.55)",
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "center",
          padding: "40px 16px",
          overflowY: "auto",
          zIndex: "10",
        }}
      >
        <div className="card" style={{ width: "100%", maxWidth: "900px", padding: "24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontFamily: "monospace", color: "var(--muted)" }}>{v.sel.serial}</div>
              <h2 className="h2" style={{ marginTop: "4px" }}>
                {v.sel.title}
              </h2>
              <span className="chip" style={{ background: v.sel.sbg, color: v.sel.sfg, marginTop: "8px" }}>
                {v.sel.status}
              </span>
            </div>
            <div style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
              <div ref={sportPicker} style={{ position: "relative" }}>
                <button
                  onClick={v.sportClick}
                  aria-label={v.sportAria}
                  title={v.sportAria}
                  style={css(v.sportBadgeStyle)}
                >
                  {v.sportIcon}
                </button>
                {v.sportPickOpen ? (
                  <>
                    <div
                      className="dayPop"
                      style={{
                        position: "absolute",
                        top: "54px",
                        right: "0",
                        zIndex: "5",
                        background: "var(--card)",
                        border: "2px solid #1f4fd1",
                        borderRadius: "12px",
                        boxShadow: "0 16px 40px rgba(10,31,68,.3)",
                        padding: "10px",
                        width: "300px",
                        transformOrigin: "top right",
                      }}
                    >
                      <div className="lbl" style={{ marginBottom: "8px" }}>
                        Pick the sport
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "6px" }}>
                        {(v.sportOpts ?? []).map((o: Item, oIndex: number) => (
                          <Fragment key={oIndex}>
                            <button onClick={o.pick} aria-pressed={o.on} style={css(o.style)}>
                              <span style={{ fontSize: "24px", lineHeight: "1" }}>{o.icon}</span>
                              <span style={{ font: "600 11px Inter" }}>{o.label}</span>
                            </button>
                          </Fragment>
                        ))}
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
              <button className={v.editCls} onClick={v.toggleEdit}>
                {v.editLabel}
              </button>
              <button className="btn2" onClick={v.closeAll} aria-label="Close">
                ✕
              </button>
            </div>
          </div>
          <div style={{ display: "flex", gap: "6px", marginTop: "16px", borderBottom: "1px solid var(--line)" }}>
            <button className="sp spOn" style={{ width: "auto" }}>
              Details
            </button>
            <button className="sp" style={{ width: "auto" }}>
              History
            </button>
            <button className="sp" style={{ width: "auto" }}>
              Photos
            </button>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "16px",
              marginTop: "16px",
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "160px minmax(0, 1fr)", gap: "10px" }}>
              <div
                data-picture-slot
                style={{
                  width: "160px",
                  aspectRatio: "5 / 7",
                  background: "var(--track)",
                  borderRadius: "8px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "12px",
                  color: "var(--muted)",
                }}
              >
                Scan: front
              </div>
            </div>
            <div>
              <div className="lbl">Card details</div>
              <div style={{ fontSize: "14px", lineHeight: "1.8", marginTop: "6px" }}>
                {"Player: "}
                {v.sel.player}
                <br />
                {"Year: "}
                {v.sel.year}
                {" · Sport: "}
                {v.selSport}
                <br />
                {"Set: "}
                {v.sel.set}
                <br />
                {"Card #: "}
                {v.sel.num}
                {" · Parallel: "}
                {v.sel.par}
                <br />
                {"Rookie: "}
                {v.sel.rc}
                {" · Auto: — · Numbered: "}
                {v.sel.run}
              </div>
            </div>
            <div>
              <div className="lbl">Acquisition and cost (locked)</div>
              <div style={{ fontSize: "14px", lineHeight: "1.8", marginTop: "6px" }}>
                {"Lot: "}
                {v.sel.lot}
                <br />
                {"Purchase date: "}
                {v.sel.date}
                <br />
                {"Purchase price: "}
                {v.sel.cost}
                <br />
                {"Total cost: "}
                {v.sel.cost} <a href="#">see entry</a>
                <br />
                Bought by: Lucas
              </div>
            </div>
            <div>
              <div className="lbl">Selling</div>
              <div style={{ fontSize: "14px", lineHeight: "1.8", marginTop: "6px" }}>
                {"Assigned to: "}
                {v.sel.assigned}
                <br />
                Location: Binder 1<br />
                {"Listed price: "}
                {v.sel.listed}
                <br />
                {"Days in stock: "}
                {v.sel.days}
                <br />
                {"eBay listing: "}
                {v.sel.ebayId}
              </div>
            </div>
          </div>
          {/* =====================================================================
  SABO: SELL ON EBAY (one-click listing)  ·  inventory card details (flowchart page 7, 7b) + Sabo concept "Sales"
  FLOW: card details -> "List on eBay" -> draft filled from the card record and its scans -> partner checks 1 or 2 boxes (price, condition) -> Upload -> card flips to Listed.
  READS: card record (title, player, year, set, card #, parallel, rookie, print run, sport, cost), scans (front/back), GET /sabo/comps/{serial}.
  WRITES on Upload: listings row { serial, channel:'ebay', price, sku = serial, offerId, listingId, listed_by, sabo_suggested_price }; card.status = Listed, card.assigned = eBay; audit_log.
  EBAY API (Sell Inventory API, OAuth user token, scopes sell.inventory + sell.account). Confirm the details against eBay's docs when building:
    1. Once: business policies (fulfillment, payment, return) via the Account API, and one inventory location (createInventoryLocation).
    2. Photos: upload scans to eBay's picture hosting (Media API) to get image URLs.
    3. PUT inventory_item/{sku = CL serial}: title, aspects (item specifics below), condition + card condition descriptors, image URLs, quantity 1.
    4. POST offer: marketplace EBAY_US, format FIXED_PRICE, trading card single category, price, policy IDs, location key, best offer on/off.
    5. POST offer/{offerId}/publish -> listingId. Save it. Revise later = update offer price.
  Sold sync: poll orders (Fulfillment API) or eBay notifications -> card.status = Sold, sale row, ship-by date for the Shipping watch.
  Store eBay IDs as text, never show them in full in the UI (mock shows •••123).
====================================================================== */}
          {v.sbCanSell ? (
            <>
              <div
                style={{
                  marginTop: "18px",
                  border: "2px solid #d7263d",
                  borderRadius: "12px",
                  padding: "14px",
                  background: "var(--soft)",
                  display: "flex",
                  gap: "14px",
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <span className="sbAv sbAvL"></span>
                <div style={{ flex: "1", minWidth: "240px" }}>
                  <div className="lbl">Sabo</div>
                  <div style={{ fontWeight: "700", fontSize: "15px", marginTop: "2px" }}>{v.sbSay}</div>
                  <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "2px" }}>
                    {"eBay sold: "}
                    {v.sbMarket}
                    {" · recommended "}
                    {v.sbRec}
                  </div>
                </div>
                <button className="btn" onClick={v.sbOpenDraft}>
                  {v.sbSellLabel}
                </button>
                <button className="btn2" onClick={v.sbWhatnot} title="Coming later">
                  Whatnot: later
                </button>
              </div>
            </>
          ) : null}
          {v.sbDraftOpen ? (
            <>
              <div
                className="fadeIn"
                style={{
                  marginTop: "14px",
                  border: "1px solid var(--line2)",
                  boxShadow: "var(--raised-small)",
                  borderRadius: "12px",
                  padding: "16px",
                  display: "grid",
                  gap: "14px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                  <div>
                    <div className="lbl">eBay listing draft · filled by Sabo</div>
                    <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "2px" }}>
                      Everything below came from the card record and its scans. Check the price, then upload.
                    </div>
                  </div>
                  <button className="btn2" onClick={v.sbCloseDraft}>
                    Cancel
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "200px minmax(0, 1fr)", gap: "16px" }}>
                  <div style={{ display: "grid", gap: "8px", alignContent: "start" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                      <div
                        data-picture-slot
                        style={{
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
                        Front scan
                      </div>
                      <div
                        data-picture-slot
                        style={{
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
                        Back scan
                      </div>
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--muted)" }}>{v.ebPhotos}</div>
                    {v.ebNoPhoto ? (
                      <>
                        <div className="acctWarn">Scan the card first. Upload stays off until it has a photo.</div>
                      </>
                    ) : null}
                  </div>
                  <div style={{ display: "grid", gap: "12px" }}>
                    <label>
                      <span className="lbl">Title</span>{" "}
                      <span style={{ fontSize: "12px", color: "var(--muted)" }}>{v.ebTitleN}</span>
                      <input className="in" value={v.ebTitle ?? ""} onChange={v.ebSetTitle} />
                    </label>
                    {v.ebTitleLong ? (
                      <>
                        <div className="acctWarn">eBay titles stop at 80 characters.</div>
                      </>
                    ) : null}
                    <div>
                      <span className="lbl">Item specifics (from the card record)</span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "6px" }}>
                        {(v.ebSpecs ?? []).map((x: Item, xIndex: number) => (
                          <Fragment key={xIndex}>
                            <span
                              className="chip"
                              style={{
                                background: "var(--card)",
                                border: "1px solid var(--line2)",
                                color: "var(--text)",
                                fontWeight: "500",
                              }}
                            >
                              <b>{x.k}:</b> {x.v}
                            </span>
                          </Fragment>
                        ))}
                      </div>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                        gap: "12px",
                      }}
                    >
                      <label>
                        <span className="lbl">Price *</span>
                        <input
                          className="in"
                          value={v.ebPrice ?? ""}
                          onChange={v.ebSetPrice}
                          style={{ fontWeight: "700", border: "2px solid #1f4fd1" }}
                        />
                      </label>{" "}
                      <label>
                        <span className="lbl">Condition *</span>
                        <select className="in" value={v.ebCond ?? ""} onChange={v.ebSetCond}>
                          <option>Near mint or better</option>
                          <option>Excellent</option>
                          <option>Very good</option>
                          <option>Poor</option>
                          <option>Graded (enter grader and grade)</option>
                        </select>
                      </label>{" "}
                      <label>
                        <span className="lbl">Shipping policy</span>
                        <select className="in" value={v.ebShip ?? ""} onChange={v.ebSetShip}>
                          <option value="env">eBay standard envelope (under $20)</option>
                          <option value="ga">Ground Advantage, tracked</option>
                        </select>
                      </label>{" "}
                      <button
                        className="btn2"
                        onClick={v.ebToggleOffer}
                        aria-pressed={v.ebOffer}
                        style={{ alignSelf: "end", textAlign: "left" }}
                      >
                        {v.ebOfferBox}
                        {" Allow best offers"}
                      </button>
                    </div>
                    <div
                      style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", fontSize: "13px" }}
                    >
                      <span>
                        {"Sabo recommends "}
                        <b>{v.sbRec}</b>
                        {". Target for 30% margin "}
                        {v.ebTarget}
                        {" · floor for 20% "}
                        {v.ebFloor}.
                      </span>
                      <button className="acctLink" onClick={v.ebUseRec}>
                        {"Use "}
                        {v.sbRec}
                      </button>
                    </div>
                    {v.ebLow ? (
                      <>
                        <div className="acctWarn">
                          This price is under our 20% floor ({v.ebFloor}). You can still upload, and History will note
                          it.
                        </div>
                      </>
                    ) : null}
                    {v.ebHigh ? (
                      <>
                        <div className="acctWarn">This is more than 25% over recent sales. It may sit for a while.</div>
                      </>
                    ) : null}
                  </div>
                </div>
                <div
                  style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "14px" }}
                >
                  <div>
                    <div className="lbl">Recent eBay sales, same card</div>
                    {v.ebHasComps ? (
                      <>
                        <table style={{ marginTop: "6px", fontSize: "13px" }}>
                          <tbody>
                            {(v.ebComps ?? []).map((x: Item, xIndex: number) => (
                              <Fragment key={xIndex}>
                                <tr>
                                  <td>{x.d}</td>
                                  <td style={{ textAlign: "right", fontWeight: "600" }}>{x.v}</td>
                                  <td>
                                    <a href="#">see sale</a>
                                  </td>
                                </tr>
                              </Fragment>
                            ))}
                          </tbody>
                        </table>
                      </>
                    ) : null}
                    {v.sbNoComps ? (
                      <>
                        <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "6px" }}>
                          No sales found in 90 days. Sabo used the 30% target price.
                        </div>
                      </>
                    ) : null}
                  </div>
                  <div>
                    <div className="lbl">If it sells at this price</div>
                    <table style={{ marginTop: "6px", fontSize: "13px" }}>
                      <tbody>
                        <tr>
                          <td>eBay fees, about 15%</td>
                          <td style={{ textAlign: "right" }}>{v.ebFees}</td>
                        </tr>
                        <tr>
                          <td>Card cost</td>
                          <td style={{ textAlign: "right" }}>{v.ebCost}</td>
                        </tr>
                        <tr>
                          <td>Supplies</td>
                          <td style={{ textAlign: "right" }}>{v.ebHand}</td>
                        </tr>
                        <tr>
                          <td>
                            <b>We keep</b>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <b>{v.ebNet}</b>
                            {" · "}
                            {v.ebMargin}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                  <button className="btn2" onClick={v.sbCloseDraft}>
                    Save as draft
                  </button>
                  <button className="btn" onClick={v.ebUpload}>
                    {v.ebUploadLabel}
                  </button>
                </div>
              </div>
            </>
          ) : null}
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "18px" }}>
            <button className="btn2">Assign</button>
            <button className="btn2">Send to grading</button>
            <button className="btn2">Mark lost</button>
            <button className="btn2">Apply to all cards of this player</button>
          </div>
        </div>
      </div>
    </>
  );
}
