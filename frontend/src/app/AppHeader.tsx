// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Top bar: logo, main navigation, extra tools, notifications bell, and the account menu (AccountMenu.tsx).
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import type { Item, ViewProps } from "./types";
import { inMenu } from "../lib/access";
import { SlidingRow } from "../lib/SlidingRow";
import { useClickAway } from "../lib/useClickAway";
import { useScreenSize } from "../lib/useScreenSize";
import { GlobalSearch } from "../features/search/GlobalSearch";
import { HelpButton } from "../features/help/HelpButton";
import { AccountMenu } from "./AccountMenu";
import { ThemePicker } from "./ThemePicker";

export function AppHeader({ v }: ViewProps) {
  const waffleMenu = useClickAway(v.menuOpen, v.closeMenu);
  const bellMenu = useClickAway(v.bellOpen, v.closeBell);
  // On a phone the areas are the second line, so the keyboard gets to them last too.
  const isPhone = useScreenSize() === "phone";
  const areas = (
    <nav className="top-bar-areas" aria-label="Areas">
      <SlidingRow className="top-bar-row" open={v.screenKey}>
        {(v.nav ?? []).map((area: Item) => (
          <button
            key={area.label}
            className={area.cls}
            aria-current={area.isOpen ? "page" : undefined}
            onClick={area.go}
          >
            {area.label}
          </button>
        ))}
      </SlidingRow>
    </nav>
  );
  return (
    <>
      <header className="top-bar">
        <span className="neonMist" aria-hidden="true">
          <span className="neonMistEdge"></span>
        </span>
        <button className="nb top-bar-home" onClick={v.goHome} aria-label="CardLot home">
          <span className="cllogo neonLogo" role="img" aria-label="CardLot"></span>
        </button>
        {isPhone ? null : areas}
        <div className="top-bar-gap"></div>
        <GlobalSearch openFound={v.openFound} openPage={v.openPage} allCards={v.searchAllCards} />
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
        <div ref={bellMenu} className="bell">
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
                className="card dayPop bell-panel"
                style={{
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
                    hidden={!v.canOpenHistory}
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
        <HelpButton />
        <AccountMenu v={v} />
        {isPhone ? areas : null}
        {v.menuOpen ? (
          <>
            <div
              ref={waffleMenu}
              className="card tools-panel"
              style={{
                padding: "10px",
                zIndex: "20",
                boxShadow: "0 10px 30px rgba(0,0,0,.25)",
              }}
            >
              <div className="lbl" style={{ padding: "6px 14px" }}>
                Extra tools
              </div>
              <button className="sp" hidden={!inMenu("calendar")} onClick={v.goCal}>
                Business calendar
              </button>
              <ThemePicker v={v} />
              <button className="sp" hidden={!inMenu("ops", "docs")} onClick={() => v.goOps("docs")}>
                Documents
              </button>
              <button className="sp" hidden={!inMenu("ops", "miles")} onClick={() => v.goOps("miles")}>
                Mileage log
              </button>
            </div>
          </>
        ) : null}
      </header>
    </>
  );
}
