// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Bulk add: draft batch with a price-sum check (7c), published as one purchase (POST /api/bookkeeping/events/purchase).
// The view only renders; every value and handler comes from the view model (v).

import { useRef } from "react";
import { WhichOwner } from "./purchase/WhichOwner";
import type { ViewProps } from "../../app/types";
import { useEscape } from "../../lib/useEscape";
import { useKeepFocus } from "../../lib/useKeepFocus";
import "./inventory.css";
import { asksKind, hasSport, sportLabel, usualKind } from "./cards/kinds";
import { AssignedToPicker, KindPicker, SportPicker } from "./addCards/CardEntryFields";
import { CardEntryList } from "./addCards/CardEntryList";
import { purchaseChannels, waysToPay } from "./purchase/purchaseLogic";
import { NameBox } from "./suggest/FormBoxes";

export function BulkAddModal({ v }: ViewProps) {
  // Closing keeps the draft batch, so Escape is safe here even with cards typed in.
  useEscape(true, v.closeBulk);
  const box = useRef<HTMLDivElement>(null);
  useKeepFocus(box);
  return (
    <>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Add bulk inventory"
        tabIndex={-1}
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
                flex: "none",
                width: "44px",
                height: "44px",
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
                  <span className="lbl">Paid for the cards *</span>
                  <input className="in" value={v.bPaid ?? ""} onChange={v.bSetPaid} placeholder="$0.00" />
                </label>{" "}
                <label>
                  <span className="lbl">Shipping paid</span>
                  <input className="in" value={v.bShipping} onChange={v.bSetShipping} placeholder="$0.00" />
                </label>
                <label>
                  <span className="lbl">Sales tax paid</span>
                  <input className="in" value={v.bSalesTax} onChange={v.bSetSalesTax} placeholder="$0.00" />
                </label>
                <label>
                  <span className="lbl">Bought through</span>
                  <select className="in" value={v.bChannel} onChange={v.bSetChannel}>
                    {purchaseChannels(v.bChannel).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="lbl">Paid with *</span>
                  <select className="in" value={v.bMethod} onChange={v.bSetMethod}>
                    {waysToPay().map(([method, label]) => (
                      <option key={method} value={method}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {v.bPartnerPaid ? (
                  <>
                    <WhichOwner value={v.bPartner} onChange={v.bSetPartner} />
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
                  Boxes with a * are required. Type a title and the player fills in from it.
                </div>
              </div>
              <div className="entry-grid">
                {asksKind() ? (
                  <label>
                    <span className="lbl">What all of them are</span>
                    <KindPicker
                      label="What all cards are"
                      value={v.bShared.kind || usualKind()}
                      onPick={(each) => v.bShare("kind", each)}
                    />
                  </label>
                ) : null}
                <label hidden={!hasSport(v.bShared.kind || usualKind())}>
                  <span className="lbl">{sportLabel(v.bShared.kind || usualKind())} for all of them</span>
                  <SportPicker
                    kind={v.bShared.kind || usualKind()}
                    label={`${sportLabel(v.bShared.kind || usualKind())} for all cards`}
                    value={v.bShared.sport}
                    onPick={(sport) => v.bShare("sport", sport)}
                  />
                </label>
                <label>
                  <span className="lbl">Assign all of them to</span>
                  <AssignedToPicker
                    label="Assign all cards to"
                    value={v.bShared.assignedTo}
                    onPick={(name) => v.bShare("assignedTo", name)}
                  />
                </label>
                <label>
                  <span className="lbl">Location for all of them</span>
                  <input
                    className="in"
                    maxLength={60}
                    value={v.bShared.location}
                    placeholder="Binder 2"
                    onChange={(e) => v.bShare("location", e.target.value)}
                  />
                </label>
              </div>
              <CardEntryList entries={v.bRows} change={v.bChangeRows} shared={v.bShared} many askCount />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
              <div
                className="bulk-check"
                style={{
                  background: v.bSumBg,
                  borderRadius: "10px",
                  padding: "12px",
                  boxShadow: "var(--raised-small)",
                }}
              >
                <div className="lbl">Card prices vs paid for the cards</div>
                <div style={{ font: "400 28px 'Bebas Neue', Impact, sans-serif" }}>
                  {v.bSum}
                  {" of "}
                  {v.bPaidText}
                </div>
                <div style={{ fontSize: "12px" }}>{v.bSumNote}</div>
              </div>
              <div
                className="bulk-check"
                style={{
                  background: v.bReqBg,
                  borderRadius: "10px",
                  padding: "12px",
                  boxShadow: "var(--raised-small)",
                }}
              >
                <div className="lbl">Required fields</div>
                <div style={{ font: "400 28px 'Bebas Neue', Impact, sans-serif" }}>{v.bReqText}</div>
                <div style={{ fontSize: "12px" }}>Each card says what it still needs.</div>
              </div>
              <div
                style={{
                  background: "var(--soft)",
                  borderRadius: "10px",
                  padding: "12px",
                  boxShadow: "var(--raised-small)",
                }}
              >
                <div className="lbl">When you publish</div>
                <div style={{ fontSize: "13px", lineHeight: "1.5", marginTop: "4px" }}>
                  {"Cards get the next serials, and status Hold (Listed if you gave a listed date). "}
                  {v.bLot
                    ? `They are one new lot: ${v.bLot} Purchase, with the next number`
                    : "Several cards from one vendor are a new lot"}
                  {". Bookkeeping gets one purchase of "}
                  {v.bTotalText}.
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
                {v.bulkCount === 1 ? " card to inventory" : " cards to inventory"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
