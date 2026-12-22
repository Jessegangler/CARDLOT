// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Top bar: logo, main navigation, notifications bell, partner menu and theme picker.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "./types";
import { css } from "../lib/css";
import { SETTINGS_TABS } from "../features/settings/SettingsView";
import { useClickAway } from "../lib/useClickAway";

export function AppHeader({ v }: ViewProps) {
  const waffleMenu = useClickAway(v.menuOpen, v.closeMenu);
  const bellMenu = useClickAway(v.bellOpen, v.closeBell);
  const settingsMenu = useClickAway(!!v.settingsMenuOpen, v.closeSettingsMenu);
  return (
    <>
      <header
        style={{
          position: "relative",
          background: "#0a1f44",
          borderBottom: "5px solid #d7263d",
          padding: "8px 20px",
          display: "flex",
          alignItems: "center",
          gap: "6px",
          flexWrap: "wrap",
        }}
      >
        <span className="neonMist" aria-hidden="true">
          <span className="neonMistEdge"></span>
        </span>
        <button
          className="nb"
          onClick={v.goHome}
          aria-label="CardLot home"
          style={{ padding: "2px 22px 2px 4px", background: "none" }}
        >
          <span
            className="cllogo neonLogo"
            role="img"
            aria-label="CardLot"
            style={{ display: "block", width: "124px", height: "64px" }}
          ></span>
        </button>
        {(v.nav ?? []).map((n: Item, nIndex: number) => (
          <Fragment key={nIndex}>
            <button className={n.cls} onClick={n.go}>
              {n.label}
            </button>
          </Fragment>
        ))}
        <div style={{ flex: "1" }}></div>
        <button className="nb" aria-label="Extra tools" ref={waffleMenu} onClick={v.toggleMenu}>
          {" "}
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <rect x="2" y="2" width="4" height="4"></rect>
            <rect x="8" y="2" width="4" height="4"></rect>
            <rect x="14" y="2" width="4" height="4"></rect>
            <rect x="2" y="8" width="4" height="4"></rect>
            <rect x="8" y="8" width="4" height="4"></rect>
            <rect x="14" y="8" width="4" height="4"></rect>
            <rect x="2" y="14" width="4" height="4"></rect>
            <rect x="8" y="14" width="4" height="4"></rect>
            <rect x="14" y="14" width="4" height="4"></rect>
          </svg>
        </button>
        <div ref={bellMenu} style={{ position: "relative" }}>
          <button className="nb" aria-label={v.bellAria} onClick={v.toggleBell} style={{ position: "relative" }}>
            {" "}
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path>
              <path d="M10 21a2 2 0 0 0 4 0"></path>
            </svg>
            {v.hasUnread ? (
              <>
                <span
                  style={{
                    position: "absolute",
                    top: "4px",
                    right: "4px",
                    minWidth: "18px",
                    height: "18px",
                    padding: "0 5px",
                    boxSizing: "border-box",
                    borderRadius: "999px",
                    background: "#d7263d",
                    color: "#fff",
                    font: "800 11px/18px Inter",
                    textAlign: "center",
                    boxShadow: "0 0 0 2px #0a1f44",
                  }}
                >
                  {v.unreadCount}
                </span>
              </>
            ) : null}
          </button>
          {v.bellOpen ? (
            <>
              <div
                className="card dayPop"
                style={{
                  position: "absolute",
                  right: "-60px",
                  top: "54px",
                  width: "380px",
                  padding: "0",
                  zIndex: "25",
                  overflow: "hidden",
                  boxShadow: "0 16px 40px rgba(0,0,0,.3)",
                  transformOrigin: "top right",
                  textAlign: "left",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "12px 14px",
                    borderBottom: "1px solid var(--line)",
                  }}
                >
                  <span
                    style={{
                      font: "400 22px 'Bebas Neue', Impact, sans-serif",
                      letterSpacing: ".05em",
                      color: "var(--ink)",
                    }}
                  >
                    {"Notifications "}
                    <span style={{ font: "700 12px Inter", color: "#d7263d", letterSpacing: "0" }}>{v.unreadText}</span>
                  </span>
                  <button
                    onClick={v.openHistory}
                    style={{
                      background: "none",
                      border: "0",
                      color: "var(--link)",
                      font: "600 12px Inter",
                      cursor: "pointer",
                    }}
                  >
                    History
                  </button>
                </div>
                <div style={{ maxHeight: "400px", overflowY: "auto" }}>
                  {v.bellEmpty ? (
                    <div style={{ padding: "22px 14px", textAlign: "center", color: "var(--muted)", fontSize: "13px" }}>
                      Nothing here yet. New notifications show up on their own.
                    </div>
                  ) : null}
                  {(v.notifTop ?? []).map((n: Item, nIndex: number) => (
                    <Fragment key={nIndex}>
                      <button
                        onClick={n.open}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "34px minmax(0, 1fr) 10px",
                          gap: "10px",
                          alignItems: "start",
                          width: "100%",
                          textAlign: "left",
                          border: "0",
                          borderBottom: "1px solid var(--track)",
                          padding: "10px 14px",
                          cursor: "pointer",
                          background: n.bg,
                          color: "var(--text)",
                          fontFamily: "Inter, sans-serif",
                        }}
                      >
                        <span
                          style={{
                            width: "34px",
                            height: "34px",
                            borderRadius: "10px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "17px",
                            background: n.iconBg,
                          }}
                        >
                          {n.icon}
                        </span>
                        <span style={{ minWidth: "0" }}>
                          <span
                            style={{ display: "block", fontSize: "13px", fontWeight: n.weight, lineHeight: "1.35" }}
                          >
                            {n.title}
                          </span>
                          <span style={{ display: "block", fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                            {n.time}
                            {" · "}
                            {n.cat}
                            {n.linkHint}
                          </span>
                        </span>
                        <span
                          style={{
                            width: "9px",
                            height: "9px",
                            borderRadius: "999px",
                            marginTop: "4px",
                            background: n.dot,
                          }}
                        ></span>
                      </button>
                    </Fragment>
                  ))}
                </div>
                <button
                  onClick={v.bellEmpty ? v.openAllNotifs : v.toggleBellAll}
                  style={{
                    width: "100%",
                    border: "0",
                    background: "var(--soft)",
                    color: "var(--link)",
                    font: "700 13px Inter",
                    padding: "12px",
                    cursor: "pointer",
                  }}
                >
                  {v.bellAllLabel}
                </button>
                {v.bellAll ? (
                  <>
                    <div
                      className="fadeIn"
                      style={{ padding: "8px 10px 12px", background: "var(--soft)", display: "grid", gap: "6px" }}
                    >
                      {(v.notifTypes ?? []).map((t: Item, tIndex: number) => (
                        <Fragment key={tIndex}>
                          <button
                            onClick={t.go}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "30px minmax(0, 1fr) 90px auto",
                              gap: "8px",
                              alignItems: "center",
                              border: "1px solid var(--line)",
                              boxShadow: "var(--raised-small)",
                              background: "var(--card)",
                              color: "var(--text)",
                              borderRadius: "10px",
                              padding: "8px 10px",
                              cursor: "pointer",
                              font: "13px Inter",
                              textAlign: "left",
                            }}
                          >
                            <span style={{ fontSize: "16px" }}>{t.icon}</span>
                            <span>
                              <b>{t.l}</b>{" "}
                              <span style={{ color: "var(--muted)", fontSize: "12px" }}>{t.unreadText}</span>
                            </span>
                            <span style={{ background: "var(--track)", borderRadius: "4px", height: "8px" }}>
                              <span
                                style={{
                                  display: "block",
                                  height: "8px",
                                  borderRadius: "4px",
                                  background: t.c,
                                  width: t.w,
                                }}
                              ></span>
                            </span>
                            <b style={{ minWidth: "24px", textAlign: "right" }}>{t.n}</b>
                          </button>
                        </Fragment>
                      ))}
                      <button className="btn" onClick={v.openAllNotifs} style={{ minHeight: "38px" }}>
                        Open the notifications page →
                      </button>
                      {v.canMarkAll ? (
                        <>
                          <button
                            onClick={v.askAll}
                            style={{
                              background: "none",
                              border: "0",
                              color: "var(--muted)",
                              font: "600 12px Inter",
                              cursor: "pointer",
                              padding: "4px",
                              textDecoration: "underline",
                            }}
                          >
                            Mark all as read…
                          </button>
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
                              They will no longer show as new. Each one stays in History.
                            </div>
                            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                              <button
                                className="btn2"
                                onClick={v.cancelAll}
                                style={{ minHeight: "34px", padding: "4px 12px" }}
                              >
                                Cancel
                              </button>
                              <button
                                className="btn"
                                onClick={v.confirmAllRead}
                                style={{ minHeight: "34px", padding: "4px 12px" }}
                              >
                                Yes, mark all read
                              </button>
                            </div>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
        <button
          className="nb"
          aria-label="Settings"
          aria-expanded={!!v.settingsMenuOpen}
          ref={settingsMenu}
          onClick={v.toggleSettingsMenu}
        >
          {" "}
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"></path>
          </svg>
        </button>{" "}
        <button
          className="nb"
          aria-label="Account: sign out"
          onClick={v.goLogin}
          style={{ background: "#d7263d", color: "#fff", fontWeight: "800", width: "44px", borderRadius: "999px" }}
        >
          {v.meInitial}
        </button>
        {/* BACKEND (gear): theme = PATCH /users/me {theme}; loaded at sign-in so each partner gets their own theme. */}
        {v.menuOpen ? (
          <>
            <div
              ref={waffleMenu}
              className="card"
              style={{
                position: "absolute",
                right: "20px",
                top: "62px",
                width: "280px",
                padding: "10px",
                zIndex: "20",
                boxShadow: "0 10px 30px rgba(0,0,0,.25)",
              }}
            >
              <div className="lbl" style={{ padding: "6px 14px" }}>
                Extra tools
              </div>
              <button className="sp" onClick={v.goCal}>
                Business calendar
              </button>{" "}
              <button className="sp" onClick={() => v.goOps("docs")}>
                Documents
              </button>
              <button className="sp" onClick={() => v.goOps("miles")}>
                Mileage log
              </button>
            </div>
          </>
        ) : null}
        {v.settingsMenuOpen ? (
          <>
            <div
              ref={settingsMenu}
              className="card"
              style={{
                position: "absolute",
                right: "20px",
                top: "62px",
                width: "280px",
                padding: "10px",
                zIndex: "20",
                boxShadow: "0 10px 30px rgba(0,0,0,.25)",
              }}
            >
              <div className="lbl" style={{ padding: "6px 14px" }}>
                Settings
              </div>
              <button
                className="sp"
                onClick={v.toggleThemePick}
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
              >
                <span>Theme</span>
                <span style={{ display: "flex", gap: "8px", alignItems: "center", color: "var(--muted)" }}>
                  <span
                    style={{
                      width: "16px",
                      height: "16px",
                      borderRadius: "4px",
                      background: v.curSwatch,
                      boxShadow: "inset 0 0 0 1px rgba(127,127,127,.4)",
                    }}
                  ></span>
                  {v.curThemeName} {v.themeArrow}
                </span>
              </button>
              {v.themePickOpen ? (
                <>
                  <div className="fadeIn" style={{ padding: "4px 14px 10px" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
                      {(v.themeOpts ?? []).map((t: Item, tIndex: number) => (
                        <Fragment key={tIndex}>
                          <button onClick={t.go} aria-pressed={t.on} style={css(t.style)}>
                            <span
                              style={{
                                display: "block",
                                height: "34px",
                                borderRadius: "6px",
                                background: t.swatch,
                                boxShadow: "inset 0 0 0 1px rgba(127,127,127,.35)",
                              }}
                            ></span>
                            <span style={{ display: "block", font: "700 12px Inter", marginTop: "6px" }}>{t.l}</span>
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}
              {SETTINGS_TABS.map(([key, label]) => (
                <button key={key} className="sp" onClick={() => v.openSettings(key)}>
                  {label}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </header>
      <div
        style={{
          background: "var(--sel)",
          color: "var(--selText)",
          fontSize: "13px",
          padding: "6px 20px",
          borderBottom: "1px solid #c7d4fb",
        }}
      >
        Still being built: Home and Sabo show made-up numbers. Click the nav bar, the calendar, the side panel, any
        table row and Add new inventory. The account button signs out.
      </div>
    </>
  );
}
