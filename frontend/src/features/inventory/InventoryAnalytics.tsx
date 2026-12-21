// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory analytics (7d).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function InventoryAnalytics({ v }: ViewProps) {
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
        <h1 className="h2">Inventory analytics</h1>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button className="btn2">Sport ▾</button>
          <button className="btn2">Status ▾</button>
          <button className="btn2">Lot ▾</button>
          <button className="btn2">Price band ▾</button>
          <button className="btn2">Graded / raw ▾</button>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px" }}>
        {(v.anTiles ?? []).map((t: Item, tIndex: number) => (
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
            </div>
          </Fragment>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "18px" }}>
        {(v.panels ?? []).map((p: Item, pIndex: number) => (
          <Fragment key={pIndex}>
            <section className="card">
              <div className="lbl">{p.t}</div>
              <p style={{ fontSize: "15px", fontWeight: "600", margin: "10px 0" }}>{p.s}</p>
              {(p.bars ?? []).map((b: Item, bIndex: number) => (
                <Fragment key={bIndex}>
                  <div
                    style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "6px", fontSize: "13px" }}
                  >
                    <span style={{ width: "120px" }}>{b.l}</span>
                    <div style={{ flex: "1", background: "var(--track)", borderRadius: "4px", height: "10px" }}>
                      <div style={{ background: "#1f4fd1", height: "10px", borderRadius: "4px", width: b.w }}></div>
                    </div>
                    <span style={{ width: "64px", textAlign: "right" }}>{b.v}</span>
                  </div>
                </Fragment>
              ))}
            </section>
          </Fragment>
        ))}
      </div>
    </>
  );
}
