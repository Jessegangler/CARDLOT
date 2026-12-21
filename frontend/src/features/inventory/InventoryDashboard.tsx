// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Inventory dashboard: counts by status, value at cost, aging.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function InventoryDashboard({ v }: ViewProps) {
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
        <h1 className="h2">Inventory dashboard</h1>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button className="btn2">Make eBay listing file</button>
          <button className="btn2">Build Whatnot show list</button>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "12px" }}>
        {(v.tiles ?? []).map((t: Item, tIndex: number) => (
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
              <div style={{ fontSize: "12px", color: "var(--muted)" }}>{t.s}</div>
            </div>
          </Fragment>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "18px" }}>
        <section className="card">
          <div className="lbl">Needs attention</div>
          {(v.attn ?? []).map((a: Item, aIndex: number) => (
            <Fragment key={aIndex}>
              <button
                className="sp"
                onClick={v.goDb}
                style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}
              >
                <span>{a.t}</span>
                <span className="chip" style={{ background: "#fdecd3", color: "#8a4b00" }}>
                  {a.n}
                </span>
              </button>
            </Fragment>
          ))}
        </section>
        <section className="card">
          <div className="lbl">Stock by age</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: "14px", height: "160px", marginTop: "14px" }}>
            {(v.ages ?? []).map((g: Item, gIndex: number) => (
              <Fragment key={gIndex}>
                <div style={{ flex: "1", display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <div style={{ fontSize: "12px", fontWeight: "600" }}>{g.n}</div>
                  <div style={{ width: "100%", background: "#1f4fd1", borderRadius: "6px 6px 0 0", height: g.h }}></div>
                  <div style={{ fontSize: "12px", color: "var(--muted)" }}>{g.l}</div>
                </div>
              </Fragment>
            ))}
          </div>
          <div className="lbl" style={{ marginTop: "18px" }}>
            {"Stock by sport "}
            <span style={{ textTransform: "none", fontWeight: "500" }}>(switch: team · player · set · year)</span>
          </div>
          {(v.sports ?? []).map((p: Item, pIndex: number) => (
            <Fragment key={pIndex}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "8px", fontSize: "13px" }}>
                <span style={{ width: "90px" }}>{p.l}</span>
                <div style={{ flex: "1", background: "var(--track)", borderRadius: "4px", height: "12px" }}>
                  <div style={{ background: "#d7263d", height: "12px", borderRadius: "4px", width: p.w }}></div>
                </div>
                <span style={{ width: "70px", textAlign: "right" }}>{p.v}</span>
              </div>
            </Fragment>
          ))}
        </section>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "18px" }}>
        <section className="card">
          <div className="lbl">Recently added</div>
          {(v.recent ?? []).map((c: Item, cIndex: number) => (
            <Fragment key={cIndex}>
              <button className="sp" onClick={c.open}>
                {c.serial}
                {" · "}
                {c.title}
              </button>
            </Fragment>
          ))}
        </section>
        <section className="card">
          <div className="lbl">Lots: best and worst return</div>
          {(v.lotsTop ?? []).map((l: Item, lIndex: number) => (
            <Fragment key={lIndex}>
              <button className="sp" onClick={v.goLots} style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{l.name}</span>
                <b>{l.ret}</b>
              </button>
            </Fragment>
          ))}
        </section>
      </div>
    </>
  );
}
