// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Add one card (7c).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment, useState } from "react";
import type { Item, ViewProps } from "../../app/types";
import { NameBox, PlayerBox, TitleBox } from "./suggest/FormBoxes";

export function AddCardModal({ v }: ViewProps) {
  const [vendor, setVendor] = useState("");
  const [title, setTitle] = useState(
    "2026 Topps Series 1 - Future Stars Kristian Campbell #125 Green Rainbow Foil /99",
  );
  const [player, setPlayer] = useState("Kristian Campbell");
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
        <div className="card" style={{ width: "100%", maxWidth: "860px", padding: "24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="h2">Add new inventory</h2>
            <button className="btn2" onClick={v.closeAll} aria-label="Close">
              ✕
            </button>
          </div>
          <div style={{ display: "flex", gap: "8px", margin: "16px 0", flexWrap: "wrap" }}>
            {(v.steps ?? []).map((s: Item, sIndex: number) => (
              <Fragment key={sIndex}>
                <button className={s.cls} onClick={s.go} style={{ width: "auto" }}>
                  {s.label}
                </button>
              </Fragment>
            ))}
          </div>
          {v.step1 ? (
            <>
              <div
                style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px" }}
              >
                <label>
                  <span className="lbl">How did we get it? *</span>
                  <select className="in">
                    <option>Purchase</option>
                    <option>Partner contribution</option>
                    <option>Trade-in</option>
                  </select>
                </label>{" "}
                <label>
                  <span className="lbl">Date *</span>
                  <input className="in" defaultValue="12/20/2026" />
                </label>{" "}
                <NameBox
                  kind="vendor"
                  label="Vendor or partner *"
                  value={vendor}
                  onChange={setVendor}
                  placeholder="Type a name, or pick one used before"
                />{" "}
                <label>
                  <span className="lbl">Payment method *</span>
                  <select className="in">
                    <option>Business debit</option>
                    <option>Show cash</option>
                    <option>PayPal</option>
                    <option>Venmo business</option>
                    <option>Partner paid personally</option>
                  </select>
                </label>{" "}
                <label>
                  <span className="lbl">Bought by *</span>
                  <select className="in">
                    <option>Jesse</option>
                    <option>Lucas</option>
                    <option>Jaren</option>
                  </select>
                </label>{" "}
                <label>
                  <span className="lbl">Lot name</span>
                  <input className="in" placeholder="Optional" />
                </label>{" "}
                <label>
                  <span className="lbl">Shipping paid</span>
                  <input className="in" placeholder="$0.00" />
                </label>{" "}
                <label>
                  <span className="lbl">Sales tax paid</span>
                  <input className="in" placeholder="$0.00" />
                </label>{" "}
                <label>
                  <span className="lbl">Receipt</span>
                  <input className="in" placeholder="Photo or email" />
                </label>
              </div>
            </>
          ) : null}
          {v.step2 ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "160px minmax(0, 1fr)", gap: "16px" }}>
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
                    textAlign: "center",
                  }}
                >
                  Card scanner: front and back
                </div>
                <div
                  style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}
                >
                  <div style={{ gridColumn: "1 / -1" }}>
                    <TitleBox label="Card title *" value={title} onChange={setTitle} />
                  </div>{" "}
                  <PlayerBox label="Player *" value={player} onChange={setPlayer} />{" "}
                  <label>
                    <span className="lbl">Sport *</span>
                    <select className="in">
                      <option>Baseball</option>
                      <option>Basketball</option>
                      <option>Football</option>
                      <option>Hockey</option>
                      <option>Soccer</option>
                      <option>Other</option>
                    </select>
                  </label>{" "}
                  <label>
                    <span className="lbl">Purchase price *</span>
                    <input className="in" defaultValue="$2.00" />
                  </label>{" "}
                  <label>
                    <span className="lbl">Assigned to</span>
                    <select className="in">
                      <option>Not assigned</option>
                      <option>eBay</option>
                      <option>Whatnot</option>
                      <option>Vendor booth</option>
                      <option>Direct</option>
                    </select>
                  </label>
                </div>
              </div>
              <div style={{ marginTop: "14px", display: "flex", flexDirection: "column", gap: "8px" }}>
                <button className="btn2" style={{ textAlign: "left" }}>
                  ▸ Card details (8 filled from the title: year, maker, set, card #, insert, parallel, print run,
                  rookie)
                </button>
                <button className="btn2" style={{ textAlign: "left" }}>
                  ▸ Grading and condition
                </button>
                <button className="btn2" style={{ textAlign: "left" }}>
                  ▸ Selling (location, listed price, market value)
                </button>
                <button className="btn2" style={{ textAlign: "left" }}>
                  ▸ Extras (tags, notes)
                </button>
              </div>
              <div
                style={{
                  background: "#fff7e6",
                  border: "1px solid #f3d9a4",
                  borderRadius: "8px",
                  padding: "10px",
                  fontSize: "13px",
                  marginTop: "12px",
                }}
              >
                Heads-up: you already have 2 of these. Add as copy 3?
              </div>
              <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                <button className="btn2">+ Add another card</button>
                <button className="btn2">Copy last card</button>
              </div>
            </>
          ) : null}
          {v.step3 ? (
            <>
              <div style={{ fontSize: "14px", lineHeight: "1.9" }}>
                <div>✓ Card prices add up to the receipt: $2.00 of $2.00</div>
                <div>✓ Every required field filled</div>
                <div>Heads-up: no photo yet on 0 cards</div>
                <div style={{ marginTop: "10px", color: "var(--muted2)" }}>
                  Saving gives each card a serial number (next: CL-000563) and status Hold, and sends the purchase to
                  Bookkeeping.
                </div>
              </div>
            </>
          ) : null}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "20px" }}>
            <button className="btn2" onClick={v.closeAll}>
              Cancel
            </button>
            <button className="btn" onClick={v.nextStep}>
              {v.nextLabel}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
