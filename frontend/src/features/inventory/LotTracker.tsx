// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Lot tracker: payback % by lot (7e).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function LotTracker({ v }: ViewProps) {
  return (
    <>
      <h1 className="h2">Lot tracker</h1>
      <div className="card" style={{ padding: "0", overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Lot</th>
              <th>Bought by</th>
              <th>Cards sold / holding</th>
              <th>All-in cost</th>
              <th>Net received</th>
              <th>Payback</th>
              <th>Net profit</th>
              <th>Return</th>
              <th>Days held</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(v.lots ?? []).map((l: Item, lIndex: number) => (
              <Fragment key={lIndex}>
                <tr className="tr" onClick={l.pick}>
                  <td>
                    <b>{l.name}</b>
                  </td>
                  <td>{l.by}</td>
                  <td>
                    {l.sold}
                    {" / "}
                    {l.hold}
                  </td>
                  <td>{l.cost}</td>
                  <td>{l.net}</td>
                  <td style={{ minWidth: "140px" }}>
                    <div style={{ background: "var(--track)", borderRadius: "4px", height: "10px" }}>
                      <div style={{ background: "#16a34a", height: "10px", borderRadius: "4px", width: l.pw }}></div>
                    </div>
                    <div style={{ fontSize: "12px" }}>{l.pct}</div>
                  </td>
                  <td>{l.profit}</td>
                  <td>{l.ret}</td>
                  <td>{l.days}</td>
                  <td>
                    <span className="chip" style={{ background: "var(--track)" }}>
                      {l.status}
                    </span>
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
          <h2 className="h2" style={{ fontSize: "18px" }}>
            {v.lot.name}: payback curve
          </h2>
          <span style={{ fontSize: "14px", color: "var(--muted2)" }}>{v.lot.insight}</span>
        </div>
        <svg
          viewBox="0 0 600 180"
          style={{ width: "100%", height: "200px", marginTop: "10px" }}
          role="img"
          aria-label="Money back over time against the all-in cost line"
        >
          <line x1="0" y1="60" x2="600" y2="60" stroke="#d97706" strokeWidth="2" strokeDasharray="6 4"></line>
          <polyline points={v.lot.curve} fill="none" stroke="#16a34a" strokeWidth="3"></polyline>
          <text x="6" y="52" fontSize="12" fill="#8a4b00">
            All-in cost
          </text>
        </svg>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "10px",
            fontSize: "13px",
          }}
        >
          <div>
            <span className="lbl">Card cost</span>
            <br />
            {v.lot.cardcost}
          </div>
          <div>
            <span className="lbl">Shipping, tax, trip</span>
            <br />
            {v.lot.extra}
          </div>
          <div>
            <span className="lbl">Gross sales</span>
            <br />
            {v.lot.gross}
          </div>
          <div>
            <span className="lbl">Break-even</span>
            <br />
            {v.lot.be}
          </div>
          <div>
            <span className="lbl">Still tied up</span>
            <br />
            {v.lot.tied}
          </div>
          <div>
            <span className="lbl">Projected return</span>
            <br />
            {v.lot.proj}
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", marginTop: "14px", flexWrap: "wrap" }}>
          <button className="btn2">Open these cards</button>
          <button className="btn2">Compare lots</button>
          <button className="btn2">Merge / split / rename</button>
        </div>
      </section>
    </>
  );
}
