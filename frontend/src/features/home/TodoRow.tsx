// One to-do on a Home board: cross it off, see where it came from and when it is due, and (your own) edit it.

import { Fragment } from "react";
import type { Item } from "../../app/types";
import { css } from "../../lib/css";

export function TodoRow({ task: t }: { task: Item }) {
  return (
    <div className="todoRow">
      <button
        className="todoCheck"
        aria-label={`Cross off: ${t.text}`}
        aria-pressed={t.isDoneS}
        onClick={t.done}
        style={css(t.boxStyle)}
      >
        {t.boxMark}
      </button>
      <div style={{ flex: "1", minWidth: "0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
          <span style={css(t.textStyle)}>{t.text}</span>
          {t.canEdit ? (
            <>
              <button
                className="todoEdit"
                onClick={t.edit}
                style={{
                  background: "none",
                  border: "0",
                  color: "var(--link)",
                  font: "600 12px Inter",
                  cursor: "pointer",
                  padding: "0 2px",
                }}
              >
                Edit
              </button>
            </>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
          {t.fromNote ? (
            <>
              <span className="chip" style={{ background: "#fff4bf", color: "#6b5200" }}>
                {"📝 from "}
                {t.from}
                {" · working on it"}
              </span>
            </>
          ) : null}
          {t.hasDue ? (
            <>
              <span className="chip" style={{ background: t.dueBg, color: t.dueFg, whiteSpace: "normal" }}>
                {t.dueText}
              </span>
            </>
          ) : null}
        </div>
        {t.askDue ? (
          <>
            <div
              className="dayPop"
              style={{
                marginTop: "8px",
                background: "#fff8db",
                border: "2px solid #f2cf3d",
                borderRadius: "12px",
                padding: "12px",
                boxShadow: "0 10px 24px rgba(60,40,0,.18)",
                transformOrigin: "top left",
                display: "grid",
                gap: "10px",
              }}
            >
              <div
                style={{
                  font: "400 20px 'Bebas Neue', Impact, sans-serif",
                  letterSpacing: ".05em",
                  color: "#3b2f00",
                }}
              >
                {t.formTitle}
              </div>
              <label>
                <span className="lbl" style={{ color: "#6b5200" }}>
                  Task
                </span>
                <textarea
                  className="in"
                  rows={2}
                  value={t.text ?? ""}
                  onChange={t.setText}
                  style={{ resize: "vertical", fieldSizing: "content" }}
                />
              </label>
              <div>
                <span className="lbl" style={{ color: "#6b5200" }}>
                  Finish by
                </span>
                <div
                  style={{
                    display: "flex",
                    gap: "6px",
                    flexWrap: "wrap",
                    marginTop: "6px",
                    alignItems: "center",
                  }}
                >
                  {(t.dueOpts ?? []).map((o: Item, oIndex: number) => (
                    <Fragment key={oIndex}>
                      <button onClick={o.go} style={css(o.style)}>
                        {o.l}
                      </button>
                    </Fragment>
                  ))}
                  <input
                    type="date"
                    className="in"
                    aria-label="Due date"
                    value={t.due ?? ""}
                    onChange={t.pickDate}
                    style={{ width: "150px", minHeight: "34px", padding: "4px 8px" }}
                  />
                </div>
              </div>
              <button className="btn" onClick={t.save}>
                Save to my to-do
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
