// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Buy check: buy / counter / pass from comps.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function BuyCheckTab({ v }: ViewProps) {
  return (
    <>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "14px",
          alignItems: "start",
        }}
      >
        <div className="card" style={{ display: "grid", gap: "12px" }}>
          <div className="lbl">At the table: what are they asking?</div>
          <button className="btn2" onClick={v.sbSnap} style={{ textAlign: "left" }}>
            📷 Snap the card (scanner fills this in)
          </button>{" "}
          <label>
            <span className="lbl">Card</span>
            <select className="in" value={v.sbBuyIdx ?? ""} onChange={v.sbSetBuy}>
              {(v.sbBuyOpts ?? []).map((o: Item, oIndex: number) => (
                <Fragment key={oIndex}>
                  <option value={o.v}>{o.l}</option>
                </Fragment>
              ))}
            </select>
          </label>{" "}
          <label>
            <span className="lbl">Their asking price</span>
            <input
              className="in"
              value={v.sbAsk ?? ""}
              onChange={v.sbSetAsk}
              placeholder="$0.00"
              style={{ fontSize: "18px", fontWeight: "700" }}
            />
          </label>
          <div style={{ fontSize: "13px", lineHeight: "1.8" }}>
            {"eBay sold median: "}
            <b>{v.sbBm}</b>
            {" ("}
            {v.sbBn})<br />
            {"Most we should pay for a 30% margin: "}
            <b>{v.sbMaxBuy}</b>
          </div>
        </div>
        <div className="card" style={{ display: "grid", gap: "12px", minHeight: "200px" }}>
          {v.sbHasVerdict ? (
            <>
              <div
                style={{
                  background: v.sbVerdictBg,
                  color: v.sbVerdictFg,
                  boxShadow: "var(--raised-small)",
                  borderRadius: "12px",
                  padding: "18px",
                  textAlign: "center",
                }}
              >
                <div style={{ font: "400 44px 'Bebas Neue', Impact, sans-serif", lineHeight: "1" }}>{v.sbVerdict}</div>
                <div style={{ fontSize: "13px", marginTop: "4px" }}>{v.sbAtAsk}</div>
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button className="btn" onClick={v.sbBuyIt}>
                  Bought it
                </button>
                <button className="btn2" onClick={v.sbPass}>
                  Passed
                </button>
              </div>
            </>
          ) : null}
          <div>
            <div className="lbl">Bought at today's show</div>
            {v.sbHasBought ? (
              <>
                <table style={{ fontSize: "13px", marginTop: "6px" }}>
                  <tbody>
                    {(v.sbBought ?? []).map((b: Item, bIndex: number) => (
                      <Fragment key={bIndex}>
                        <tr>
                          <td>{b.t}</td>
                          <td style={{ textAlign: "right" }}>{b.p}</td>
                        </tr>
                      </Fragment>
                    ))}
                    <tr>
                      <td>
                        <b>Total</b>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <b>{v.sbBoughtTot}</b>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </>
            ) : null}
            {v.sbNoBought ? (
              <>
                <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "6px" }}>
                  Nothing yet. Type an asking price to get buy, counter or pass.
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
