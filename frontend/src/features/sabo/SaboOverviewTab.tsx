// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Sabo overview: S/A/B/O cards and activity feed.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";

export function SaboOverviewTab({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px" }}>
        {(v.sbPillars ?? []).map((p: Item, pIndex: number) => (
          <Fragment key={pIndex}>
            <div className="pil" style={{ borderTop: `4px solid ${p.c}` }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <span className="pilL" style={{ background: p.c }}>
                  {p.k}
                </span>
                <div>
                  <div style={{ fontWeight: "700", fontSize: "15px" }}>{p.name}</div>
                  <div style={{ fontSize: "12px", color: "var(--muted)" }}>{p.who}</div>
                </div>
              </div>
              <div style={{ font: "400 38px 'Bebas Neue', Impact, sans-serif", lineHeight: "1", color: "var(--ink)" }}>
                {p.n} <span style={{ font: "500 13px Inter", color: "var(--muted)" }}>{p.nl}</span>
              </div>
              <div style={{ fontSize: "13px", color: "var(--muted2)", minHeight: "38px" }}>{p.what}</div>
              <button className="btn" onClick={p.go} style={{ justifySelf: "start" }}>
                {p.act}
              </button>
            </div>
          </Fragment>
        ))}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 2fr) minmax(260px, 1fr)",
          gap: "14px",
          alignItems: "start",
        }}
      >
        <div className="card" style={{ padding: "0", overflow: "hidden" }}>
          <div
            style={{
              padding: "14px 16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              borderBottom: "1px solid var(--line)",
            }}
          >
            <b>What Sabo did and suggested</b>
            <span style={{ fontSize: "12px", color: "var(--muted)" }}>Every item is also in History</span>
          </div>
          {(v.sbFeed ?? []).map((f: Item, fIndex: number) => (
            <Fragment key={fIndex}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "30px minmax(0, 1fr) auto",
                  gap: "10px",
                  alignItems: "center",
                  padding: "10px 16px",
                  borderBottom: "1px solid var(--track)",
                }}
              >
                <span className="pilL" style={{ width: "26px", height: "26px", fontSize: "17px", background: f.c }}>
                  {f.k}
                </span>
                <div style={{ fontSize: "13px" }}>
                  {f.t}
                  <div style={{ fontSize: "12px", color: "var(--muted)" }}>{f.s}</div>
                </div>
                <span style={{ fontSize: "12px", color: "var(--muted)", whiteSpace: "nowrap" }}>{f.when}</span>
              </div>
            </Fragment>
          ))}
        </div>
        <div className="card" style={{ display: "grid", gap: "10px" }}>
          <b>How Sabo works</b>
          <div style={{ fontSize: "13px", lineHeight: "1.6", color: "var(--muted2)" }}>
            {
              "Sabo reads our inventory, sales, books and calendar, and drafts the boring parts. It never lists, buys, bids, posts or sends on its own. Anything Sabo filled in is marked "
            }
            <span className="sbTag">
              <span className="sbAv"></span>
              {" Sabo"}
            </span>
            {" so you know to check it."}
          </div>
          <div style={{ fontSize: "13px", lineHeight: "1.6", color: "var(--muted2)" }}>
            Only Jesse approves, reverses and locks the books.
          </div>
        </div>
      </div>
    </>
  );
}
