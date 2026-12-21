// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Bulk add: draft batch with a price-sum check (7c), published as one purchase (POST /api/bookkeeping/events/purchase).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import "./inventory.css";
import { ASSIGNED_TO, SPORTS } from "./cards/cardEditLogic";
import { PARTNER_LABELS, PAYMENT_LABELS } from "./purchase/purchaseLogic";
import { NameBox, PlayerBox, TitleBox } from "./suggest/FormBoxes";

export function BulkAddModal({ v }: ViewProps) {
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
          padding: "32px 16px",
          overflowY: "auto",
          zIndex: "10",
        }}
      >
        <div
          className="card dayPop"
          style={{ width: "100%", maxWidth: "1100px", padding: "0", overflow: "hidden", transformOrigin: "top center" }}
        >
          <div
            style={{
              background: "#0a1f44",
              backgroundImage: "repeating-linear-gradient(135deg, transparent 0 18px, rgba(255,255,255,.06) 18px 36px)",
              color: "#fff",
              padding: "18px 22px",
              borderBottom: "5px solid #d7263d",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: "12px",
            }}
          >
            <div>
              <div style={{ color: "#9fb4e8", font: "700 11px Inter", letterSpacing: ".16em" }}>
                📦 BULK ADD · DRAFT BATCH
              </div>
              <div
                style={{
                  font: "400 34px 'Bebas Neue', Impact, sans-serif",
                  fontStyle: "italic",
                  letterSpacing: ".04em",
                  lineHeight: "1.05",
                }}
              >
                {v.bulkName}
              </div>
              <div style={{ fontSize: "13px", color: "#c9d3ea", marginTop: "4px" }}>
                Nothing here is in the inventory yet. You can close it and come back, but reloading the page clears it.
              </div>
            </div>
            <button
              aria-label="Close"
              onClick={v.closeBulk}
              style={{
                background: "rgba(255,255,255,.12)",
                color: "#fff",
                border: "1px solid rgba(255,255,255,.35)",
                borderRadius: "8px",
                width: "40px",
                height: "40px",
                font: "700 18px Inter",
                cursor: "pointer",
              }}
            >
              ×
            </button>
          </div>
          <div style={{ padding: "18px 22px", display: "grid", gap: "16px" }}>
            <div>
              <div className="lbl">1. Purchase details (shared by every card in the batch)</div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: "10px",
                  marginTop: "8px",
                }}
              >
                <label>
                  <span className="lbl">Purchase date *</span>
                  <input className="in" type="date" value={v.bDate ?? ""} onChange={v.bSetDate} />
                </label>{" "}
                <NameBox
                  kind="vendor"
                  label="Vendor *"
                  value={v.bFrom ?? ""}
                  onChange={v.bSetFrom}
                  placeholder="Who we bought from"
                />{" "}
                <label>
                  <span className="lbl">Total paid *</span>
                  <input className="in" value={v.bPaid ?? ""} onChange={v.bSetPaid} placeholder="$0.00" />
                </label>{" "}
                <label>
                  <span className="lbl">Paid with</span>
                  <select className="in" value={v.bMethod} onChange={v.bSetMethod}>
                    {Object.entries(PAYMENT_LABELS).map(([method, label]) => (
                      <option key={method} value={method}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {v.bPartnerPaid ? (
                  <>
                    <label>
                      <span className="lbl">Which partner paid *</span>
                      <select className="in" value={v.bPartner} onChange={v.bSetPartner}>
                        {Object.entries(PARTNER_LABELS).map(([partner, label]) => (
                          <option key={partner} value={partner}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="lbl">Pay back, or add to capital? *</span>
                      <select className="in" value={v.bChoice} onChange={v.bSetChoice}>
                        <option value="">Pick one</option>
                        <option value="pay_back">Pay them back</option>
                        <option value="add_to_capital">Add to their capital</option>
                      </select>
                    </label>
                  </>
                ) : null}
              </div>
            </div>
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "10px",
                  flexWrap: "wrap",
                }}
              >
                <div className="lbl">2. Cards in this batch ({v.bulkCount})</div>
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                  Each row needs a price, and a title or a player. Paste a title and the player fills in from it.
                </div>
              </div>
              <div
                style={{ overflowX: "auto", marginTop: "8px", border: "1px solid var(--line)", borderRadius: "10px" }}
              >
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Card title</th>
                      <th>Player *</th>
                      <th>Sport</th>
                      <th>Price *</th>
                      <th>Assigned to</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.bRows ?? []).map((r: Item, rIndex: number) => (
                      <Fragment key={rIndex}>
                        <tr style={{ background: r.bg }}>
                          <td style={{ color: "var(--muted)" }}>{r.n}</td>
                          <td style={{ minWidth: "260px" }}>
                            <TitleBox
                              ariaLabel={`Card ${r.n} title`}
                              value={r.title ?? ""}
                              onChange={r.setTitle}
                              placeholder="2025 Topps Chrome - Player #1"
                            />
                          </td>
                          <td style={{ minWidth: "150px" }}>
                            <PlayerBox
                              ariaLabel={`Card ${r.n} player`}
                              value={r.player ?? ""}
                              onChange={r.setPlayer}
                              placeholder="Required"
                            />
                          </td>
                          <td>
                            <select
                              className="in"
                              style={{ minWidth: "110px" }}
                              aria-label={`Card ${r.n} sport`}
                              value={r.sport}
                              onChange={r.setSport}
                            >
                              {SPORTS.map(({ name }) => (
                                <option key={name} value={name}>
                                  {name || "—"}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td style={{ minWidth: "90px" }}>
                            <input
                              className="in"
                              value={r.price ?? ""}
                              onChange={r.setPrice}
                              placeholder="$0.00"
                              style={{ borderColor: r.prBorder }}
                            />
                          </td>
                          <td>
                            <select
                              className="in"
                              style={{ minWidth: "120px" }}
                              aria-label={`Card ${r.n} assigned to`}
                              value={r.assignedTo}
                              onChange={r.setAssignedTo}
                            >
                              {ASSIGNED_TO.map((name) => (
                                <option key={name} value={name}>
                                  {name || "Not assigned"}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <button
                              className="btn2"
                              aria-label="Remove card from batch"
                              onClick={r.remove}
                              style={{ minHeight: "36px", padding: "4px 10px" }}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: "8px", marginTop: "10px", flexWrap: "wrap" }}>
                <button className="btn2" onClick={v.bAdd}>
                  + Add a card
                </button>
                <button className="btn2" onClick={v.bAdd5}>
                  + Add 5 rows
                </button>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
              <div style={{ background: v.bSumBg, borderRadius: "10px", padding: "12px" }}>
                <div className="lbl">Card prices vs total paid</div>
                <div style={{ font: "400 28px 'Bebas Neue', Impact, sans-serif" }}>
                  {v.bSum}
                  {" of "}
                  {v.bPaidText}
                </div>
                <div style={{ fontSize: "12px" }}>{v.bSumNote}</div>
              </div>
              <div style={{ background: v.bReqBg, borderRadius: "10px", padding: "12px" }}>
                <div className="lbl">Required fields</div>
                <div style={{ font: "400 28px 'Bebas Neue', Impact, sans-serif" }}>{v.bReqText}</div>
                <div style={{ fontSize: "12px" }}>Rows missing something are shaded red.</div>
              </div>
              <div style={{ background: "var(--soft)", borderRadius: "10px", padding: "12px" }}>
                <div className="lbl">When you publish</div>
                <div style={{ fontSize: "13px", lineHeight: "1.5", marginTop: "4px" }}>
                  {"Cards get the next serials and status Hold. "}
                  {v.bLot
                    ? `They are one new lot: ${v.bLot} Purchase, with the next number`
                    : "Several cards from one vendor are a new lot"}
                  {". Bookkeeping gets one purchase of "}
                  {v.bPaidText}.
                </div>
              </div>
            </div>
            {v.bError ? (
              <div role="alert" className="purchase-error">
                {v.bError}
              </div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
              <button className="btn2" onClick={v.bDiscard}>
                Discard batch
              </button>
              <button className="btn2" onClick={v.closeBulk}>
                Keep draft and close
              </button>
              <button className="btn" disabled={v.bSaving} onClick={v.bPublish}>
                {"Publish "}
                {v.bulkCount}
                {" cards to inventory"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
