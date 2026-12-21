// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory database table with hover photo preview.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function InventoryDatabase({ v }: ViewProps) {
  return (
    <>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <h1 className="h2">
          {"Inventory database "}
          <span style={{ font: "500 15px Inter", color: "var(--muted)" }}>562 cards</span>
        </h1>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          {v.hasDraft ? (
            <>
              <button
                onClick={v.openBulk}
                style={{
                  border: "2px dashed #c9a227",
                  background: "#fff8db",
                  color: "#6b5200",
                  borderRadius: "8px",
                  padding: "8px 12px",
                  font: "700 13px Inter",
                  cursor: "pointer",
                  minHeight: "44px",
                }}
              >
                {"📦 Draft batch: "}
                {v.bulkCount}
                {" cards waiting"}
              </button>
            </>
          ) : null}
          <button className="btn2">Export CSV</button>
          <button
            className="btn2"
            onClick={v.openBulk}
            style={{ border: "2px solid #d7263d", color: "#d7263d", fontWeight: "700" }}
          >
            + Add bulk inventory
          </button>
          <button className="btn2" onClick={v.openPurchase}>
            + New purchase
          </button>
          <button className="btn2" onClick={v.openSale}>
            + New sale
          </button>
          <button className="btn2" onClick={v.openTrade}>
            Trade
          </button>
          <button className="btn2" onClick={v.openGrading}>
            Grading
          </button>
          <button className="btn2" onClick={v.openShowMode}>
            Show mode
          </button>
          <button className="btn2" onClick={v.openWhatnot}>
            Whatnot show
          </button>
          <button className="btn2" onClick={v.openShowCash}>
            Show cash
          </button>
          <button className="btn" onClick={v.openAdd}>
            + Add new inventory
          </button>
        </div>
      </div>
      <div
        className="card"
        style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center", padding: "12px" }}
      >
        <label style={{ flex: "1 1 260px" }}>
          <span className="lbl" style={{ display: "block", marginBottom: "4px" }}>
            Search
          </span>
          <input className="in" placeholder="Title, player, set or serial #" />
        </label>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
          <button className="btn2">Status: All ▾</button>
          <button className="btn2">Assigned to: All ▾</button>
          <button className="btn2">Sport: All ▾</button>
          <button className="btn2">Location ▾</button>
          <button className="btn2">Additional parameters filter</button>
          <button className="btn2">Saved views ▾</button>
          <button className="btn2">Columns ▾</button>
        </div>
      </div>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", fontSize: "13px" }}>
        <span className="lbl" style={{ alignSelf: "center" }}>
          Saved views:
        </span>
        <span className="chip" style={{ background: "var(--sel)", color: "var(--link)" }}>
          To list on eBay
        </span>
        <span className="chip" style={{ background: "var(--sel)", color: "var(--link)" }}>
          Bundle box
        </span>
        <span className="chip" style={{ background: "var(--sel)", color: "var(--link)" }}>
          Listed 30+ days
        </span>
        <span className="chip" style={{ background: "var(--sel)", color: "var(--link)" }}>
          Needs review
        </span>
        <span className="chip" style={{ background: "var(--sel)", color: "var(--link)" }}>
          At grader
        </span>
        <span className="chip" style={{ background: "var(--sel)", color: "var(--link)" }}>
          Sold this month
        </span>
      </div>
      <div className="peekWrap" style={{ position: "relative" }}>
        <div
          className="peek"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "0",
            top: "0",
            width: v.peekC.w,
            pointerEvents: "none",
            zIndex: "30",
            opacity: "0",
            transition: "opacity .08s linear",
            willChange: "transform",
          }}
        >
          {v.peekOn ? (
            <>
              <div
                style={{
                  height: v.peekC.h,
                  borderRadius: "8px",
                  padding: "5px",
                  background: "linear-gradient(135deg, #e9edf5, #b9c2d3 45%, #f4f6fa 60%, #9aa5ba)",
                  boxShadow: "0 6px 18px rgba(10,31,68,.35)",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    borderRadius: "5px",
                    background: v.peekC.grad,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    padding: "6px",
                    color: "#fff",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      font: "800 9px Inter",
                      letterSpacing: ".06em",
                    }}
                  >
                    <span>{v.peekC.year}</span>
                    <span>{v.peekC.rcTag}</span>
                  </div>
                  <div
                    style={{
                      flex: "1",
                      margin: "6px 4px",
                      borderRadius: "50% 50% 8px 8px",
                      background: "rgba(255,255,255,.22)",
                    }}
                  ></div>
                  <div style={{ background: "rgba(0,0,0,.45)", borderRadius: "4px", padding: "3px 4px" }}>
                    <div
                      style={{
                        font: "400 14px 'Bebas Neue', Impact, sans-serif",
                        letterSpacing: ".04em",
                        lineHeight: "1.05",
                      }}
                    >
                      {v.peekC.player}
                    </div>
                    <div style={{ font: "600 8px Inter", opacity: ".9" }}>
                      {v.peekC.set}
                      {" #"}
                      {v.peekC.num}
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
        <div className="card" style={{ padding: "0", overflowX: "auto" }}>
          <div
            style={{
              padding: "10px 14px",
              background: "var(--soft)",
              borderBottom: "1px solid var(--line)",
              fontSize: "13px",
              display: "flex",
              gap: "10px",
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <b>Bulk actions (tick rows):</b>
            {
              " Set field · Assigned to · Location · Tags · Add to Whatnot show · Send to grading · Mark listed · eBay listing file"
            }
          </div>
          <table>
            <thead>
              <tr>
                <th>
                  <input type="checkbox" aria-label="Select all" />
                </th>
                <th>Status</th>
                <th>Serial #</th>
                <th>Assigned to</th>
                <th>Card title</th>
                <th>Purchase date</th>
                <th>Total cost</th>
                <th>Listed price</th>
                <th>Days in stock</th>
              </tr>
            </thead>
            <tbody onMouseLeave={v.peekOff}>
              {(v.cards ?? []).map((c: Item, cIndex: number) => (
                <Fragment key={cIndex}>
                  <tr className="tr" onClick={c.open} onMouseEnter={c.peek} onMouseMove={v.peekMove}>
                    <td>
                      <input type="checkbox" aria-label="Select card" />
                    </td>
                    <td>
                      <span className="chip" style={{ background: c.sbg, color: c.sfg }}>
                        {c.status}
                      </span>
                    </td>
                    <td style={{ fontFamily: "monospace" }}>{c.serial}</td>
                    <td>{c.assigned}</td>
                    <td>
                      {c.title}{" "}
                      {c.flag ? (
                        <>
                          <span className="chip" style={{ background: "#fdecd3", color: "#8a4b00" }}>
                            needs review
                          </span>
                        </>
                      ) : null}
                    </td>
                    <td>{c.date}</td>
                    <td>{c.cost}</td>
                    <td>{c.listed}</td>
                    <td>{c.days}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
