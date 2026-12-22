// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Notifications inbox.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";

export function InboxTab({ v }: ViewProps) {
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
        {(v.notifTypes ?? []).map((t: Item, tIndex: number) => (
          <Fragment key={tIndex}>
            <button onClick={t.pick} aria-pressed={t.on} style={css(t.tileStyle)}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "22px" }}>{t.icon}</span>
                <span
                  style={{ font: "400 36px 'Bebas Neue', Impact, sans-serif", lineHeight: "1", color: "var(--ink)" }}
                >
                  {t.n}
                </span>
              </div>
              <div style={{ font: "700 13px Inter", marginTop: "4px" }}>{t.l}</div>
              <div style={{ fontSize: "12px", color: t.uc }}>{t.unreadText}</div>
              <div style={{ background: "var(--track)", borderRadius: "4px", height: "6px", marginTop: "8px" }}>
                <div style={{ height: "6px", borderRadius: "4px", background: t.c, width: t.w }}></div>
              </div>
            </button>
          </Fragment>
        ))}
      </div>
      <div
        className="card"
        style={{ padding: "12px 14px", display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}
      >
        {(v.notifCats ?? []).map((c: Item, cIndex: number) => (
          <Fragment key={cIndex}>
            <button onClick={c.go} aria-pressed={c.on} style={css(c.style)}>
              {c.l} <span style={{ opacity: ".75" }}>{c.n}</span>
            </button>
          </Fragment>
        ))}
        <span style={{ flex: "1" }}></span>
        <button onClick={v.toggleUnreadOnly} aria-pressed={v.unreadOnlyS} style={css(v.unreadOnlyStyle)}>
          Unread only
        </button>
      </div>
      {(v.notifGroups ?? []).map((g: Item, gIndex: number) => (
        <Fragment key={gIndex}>
          <section>
            <div className="lbl" style={{ margin: "4px 0 8px" }}>
              {g.label}
            </div>
            <div className="card" style={{ padding: "0", overflow: "hidden" }}>
              {(g.items ?? []).map((n: Item, nIndex: number) => (
                <Fragment key={nIndex}>
                  <div style={{ borderBottom: "1px solid var(--track)", background: n.bg }}>
                    <button
                      onClick={n.toggle}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "40px minmax(0, 1fr) auto",
                        gap: "12px",
                        alignItems: "center",
                        width: "100%",
                        textAlign: "left",
                        border: "0",
                        background: "none",
                        padding: "12px 16px",
                        cursor: "pointer",
                        color: "var(--text)",
                        fontFamily: "Inter, sans-serif",
                      }}
                    >
                      <span
                        style={{
                          width: "40px",
                          height: "40px",
                          borderRadius: "12px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "20px",
                          background: n.iconBg,
                        }}
                      >
                        {n.icon}
                      </span>
                      <span style={{ minWidth: "0" }}>
                        <span style={{ display: "block", fontSize: "14px", fontWeight: n.weight }}>{n.title}</span>
                        <span style={{ display: "block", fontSize: "12px", color: "var(--muted)", marginTop: "2px" }}>
                          {n.time}
                          {" · "}
                          {n.cat}
                        </span>
                      </span>
                      <span style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <span style={{ width: "9px", height: "9px", borderRadius: "999px", background: n.dot }}></span>
                        <span style={{ color: "var(--muted)" }}>{n.arrow}</span>
                      </span>
                    </button>
                    {n.expanded ? (
                      <>
                        <div className="fadeIn" style={{ padding: "0 16px 14px 68px", display: "grid", gap: "10px" }}>
                          <div style={{ fontSize: "14px", lineHeight: "1.5", color: "var(--muted2)" }}>{n.body}</div>
                          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                            {n.hasLink ? (
                              <>
                                <button
                                  className="btn"
                                  onClick={n.open}
                                  style={{ minHeight: "36px", padding: "6px 14px" }}
                                >
                                  {n.linkLabel}
                                  {" →"}
                                </button>
                              </>
                            ) : null}
                            <button
                              className="btn2"
                              onClick={n.flip}
                              style={{ minHeight: "36px", padding: "6px 12px" }}
                            >
                              {n.flipLabel}
                            </button>
                          </div>
                        </div>
                      </>
                    ) : null}
                  </div>
                </Fragment>
              ))}
            </div>
          </section>
        </Fragment>
      ))}
      {v.noNotifs ? (
        <>
          <div className="card" style={{ textAlign: "center", color: "var(--muted)", padding: "32px" }}>
            You're all caught up. 🎉
          </div>
        </>
      ) : null}
      {v.canMarkAll ? (
        <>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button className="btn2" onClick={v.askAll}>
              Mark all as read…
            </button>
          </div>
        </>
      ) : null}
      {v.confirmAll ? (
        <>
          <div
            className="fadeIn"
            style={{
              border: "2px solid #d7263d",
              background: "var(--card)",
              borderRadius: "10px",
              padding: "10px 12px",
              display: "grid",
              gap: "8px",
            }}
          >
            <div style={{ font: "700 13px Inter", color: "var(--text)" }}>
              {"Mark all "}
              {v.unreadNum}
              {" unread notifications as read?"}
            </div>
            <div style={{ fontSize: "12px", color: "var(--muted)" }}>
              They will no longer show as new. Each one stays in this list.
            </div>
            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
              <button className="btn2" onClick={v.cancelAll} style={{ minHeight: "34px", padding: "4px 12px" }}>
                Cancel
              </button>
              <button className="btn" onClick={v.confirmAllRead} style={{ minHeight: "34px", padding: "4px 12px" }}>
                Yes, mark all read
              </button>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
