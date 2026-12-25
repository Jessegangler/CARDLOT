// The rolling calendar on Home: what is on in the next two weeks, and a button to add something.

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { can } from "../../lib/whoIsIn";

export function ComingUp({ v }: ViewProps) {
  return (
    <>
      <a
        href="#"
        onClick={v.goCal}
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          textDecoration: "none",
          color: "var(--text)",
          minHeight: "44px",
        }}
      >
        <span className="h2" style={{ fontSize: "18px" }}>
          Rolling calendar
        </span>
        <span style={{ fontSize: "13px", color: "var(--link)" }}>Open ›</span>
      </a>
      <div style={{ fontSize: "13px", color: "var(--muted)", marginBottom: "8px" }}>Coming up</div>
      {(v.upcoming ?? []).length ? null : (
        <p style={{ margin: "0 0 8px", fontSize: "14px" }}>Nothing in the next 2 weeks.</p>
      )}
      {(v.upcoming ?? []).map((e: Item, eIndex: number) => (
        <Fragment key={eIndex}>
          <button
            className="sp"
            onClick={e.open}
            style={{ borderTop: "1px solid var(--track)", borderRadius: "0", padding: "10px 4px" }}
          >
            <div style={{ fontSize: "12px", fontWeight: "700", color: "var(--muted)" }}>
              {e.dayLabel}
              {" · "}
              {e.time}
            </div>
            <div style={{ fontSize: "14px", marginTop: "2px", color: "var(--text)" }}>{e.title}</div>
            <span className="chip" style={{ background: e.bg, color: e.fg, marginTop: "4px" }}>
              {e.type}
            </span>
          </button>
        </Fragment>
      ))}
      <button className="btn2" hidden={!can("team")} onClick={v.goCal} style={{ width: "100%", marginTop: "12px" }}>
        + Add event
      </button>
    </>
  );
}
