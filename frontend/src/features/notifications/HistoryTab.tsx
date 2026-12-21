// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// History: append-only log of every task, note and notification event.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";

export function HistoryTab({ v }: ViewProps) {
  return (
    <>
      <div className="card" style={{ padding: "14px", display: "grid", gap: "10px" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(200px, 2fr) repeat(2, minmax(140px, 1fr))",
            gap: "10px",
          }}
        >
          <label>
            <span className="lbl">Search</span>
            <input
              className="in"
              value={v.hq ?? ""}
              onChange={v.setHq}
              placeholder="Words, a person, a card, a serial #"
            />
          </label>
          <label>
            <span className="lbl">From</span>
            <input className="in" type="date" value={v.hFrom ?? ""} onChange={v.setHFrom} />
          </label>
          <label>
            <span className="lbl">To</span>
            <input className="in" type="date" value={v.hTo ?? ""} onChange={v.setHTo} />
          </label>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
          <span className="lbl" style={{ marginRight: "4px" }}>
            Type
          </span>
          {(v.hCats ?? []).map((c: Item, cIndex: number) => (
            <Fragment key={cIndex}>
              <button onClick={c.go} aria-pressed={c.on} style={css(c.style)}>
                {c.l}
              </button>
            </Fragment>
          ))}
        </div>
        <div style={{ fontSize: "12px", color: "var(--muted)" }}>
          {v.hCount}
          {
            " · Every notification, sticky note and to-do change is kept here forever. Nothing in History can be edited or deleted."
          }
        </div>
      </div>
      <div className="card" style={{ padding: "0", overflow: "hidden" }}>
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Type</th>
              <th>Who</th>
              <th>What happened</th>
            </tr>
          </thead>
          <tbody>
            {(v.hRows ?? []).map((h: Item, hIndex: number) => (
              <Fragment key={hIndex}>
                <tr>
                  <td style={{ whiteSpace: "nowrap", color: "var(--muted)", fontSize: "13px" }}>{h.ts}</td>
                  <td>
                    <span className="chip" style={{ background: h.bg, color: "#1b1f2a" }}>
                      {h.icon} {h.cat}
                    </span>
                  </td>
                  <td style={{ fontSize: "13px" }}>{h.who}</td>
                  <td style={{ fontSize: "13px" }}>{h.text}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
        {v.hNone ? (
          <>
            <div style={{ padding: "24px", textAlign: "center", color: "var(--muted)" }}>
              Nothing matches those filters.
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
