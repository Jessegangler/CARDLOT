// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Sell on eBay: price watch for Hold / Listed cards.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function SellOnEbayTab({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
        {(v.sbTiles ?? []).map((t: Item, tIndex: number) => (
          <Fragment key={tIndex}>
            <div className="card" style={{ padding: "14px" }}>
              <div style={{ fontSize: "12px", color: "var(--muted)", fontWeight: "600" }}>{t.k}</div>
              <div
                style={{
                  font: "400 34px 'Bebas Neue', Impact, sans-serif",
                  lineHeight: "1.1",
                  color: "var(--ink)",
                  marginTop: "4px",
                }}
              >
                {t.v}
              </div>
              <div style={{ fontSize: "12px", color: "var(--muted)" }}>{t.t}</div>
            </div>
          </Fragment>
        ))}
      </div>
      <div className="card" style={{ padding: "0", overflow: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Card</th>
              <th>Status</th>
              <th>Cost</th>
              <th>Listed</th>
              <th>eBay sold</th>
              <th>vs cost</th>
              <th>Sabo says</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(v.sbRows ?? []).map((r: Item, rIndex: number) => (
              <Fragment key={rIndex}>
                <tr>
                  <td style={{ maxWidth: "340px" }}>
                    <div style={{ fontFamily: "monospace", fontSize: "12px", color: "var(--muted)" }}>{r.serial}</div>
                    <div style={{ fontSize: "13px" }}>{r.title}</div>
                  </td>
                  <td>
                    <span className="chip" style={{ background: r.sbg, color: r.sfg }}>
                      {r.status}
                    </span>
                  </td>
                  <td>{r.cost}</td>
                  <td>{r.listed}</td>
                  <td>
                    <b>{r.market}</b>
                    <div style={{ fontSize: "11px", color: "var(--muted)" }}>{r.n}</div>
                  </td>
                  <td style={{ color: r.upC, fontWeight: "700" }}>{r.up}</td>
                  <td style={{ fontSize: "13px", color: r.sayC, fontWeight: "600", maxWidth: "220px" }}>{r.say}</td>
                  <td>
                    {r.hasAct ? (
                      <>
                        <button className="btn" style={{ padding: "8px 12px", whiteSpace: "nowrap" }} onClick={r.go}>
                          {r.act}
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: "12px", color: "var(--muted)" }}>
        Recommended price = recent sold median, rounded to .99, never under the 20% floor. A price-jump alert goes out
        when a Hold card's sold price is 30% or more over what we paid.
      </div>
    </>
  );
}
