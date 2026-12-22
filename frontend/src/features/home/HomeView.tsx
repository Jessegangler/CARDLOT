// Ported from the clickable mockup ("CARDLOT app: rough UI mockup").
// Home: per-partner to-do lists, sticky-note board, highlights.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment } from "react";
import "./home.css";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";
import { Problem } from "../performance/page";
import { RecapNotes } from "../performance/recap/RecapNotes";
import { useRecapNotes } from "../performance/recap/useRecapNotes";
import { HomeShortcuts } from "./HomeShortcuts";
import { OutsideImpressions } from "./OutsideImpressions";
import { currentHighlights } from "./outsideNews";
import { RecentSales } from "./RecentSales";
import { GameDayBanner, SideDecor } from "./SideDecor";
import { TrashCan } from "./TrashCan";
import { UpNext } from "./UpNext";
import { useOutsideNow } from "./useOutsideNow";

export function HomeView({ v }: ViewProps) {
  const outside = useOutsideNow();
  const recaps = useRecapNotes();
  // With sign-in switched off nobody is picked at first. Whoever clicks a note is then taken to be its owner.
  const nobodyPicked = !(v.members ?? []).some((m: Item) => m.name === v.me);
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", flex: "1", alignItems: "stretch" }}>
        <aside
          style={{
            flex: "1 1 240px",
            maxWidth: "280px",
            background: "var(--card)",
            borderRight: "1px solid var(--line)",
            padding: "18px 16px",
            boxSizing: "border-box",
          }}
        >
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
          <button className="btn2" onClick={v.goCal} style={{ width: "100%", marginTop: "12px" }}>
            + Add event
          </button>
          <UpNext next={(v.upcoming ?? [])[0]} />
          <HomeShortcuts />
          <SideDecor side="left" />
        </aside>
        <main
          style={{
            flex: "999 1 520px",
            minWidth: "0",
            padding: "24px",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <h1 className="h2" style={{ fontSize: "28px" }}>
                {"Game day, "}
                {v.me}
              </h1>
              <div style={{ display: "flex", gap: "6px", alignItems: "center", marginTop: "6px", flexWrap: "wrap" }}>
                <span className="lbl">Mockup only, signed in as:</span>
                {(v.meBtns ?? []).map((u: Item, uIndex: number) => (
                  <Fragment key={uIndex}>
                    <button onClick={u.go} aria-pressed={u.on} style={css(u.style)}>
                      {u.name}
                    </button>
                  </Fragment>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button className="btn2">30 days</button>
              <button className="btn">90 days</button>
              <button className="btn2">Quarter</button>
              <button className="btn2">Year</button>
              <button className="btn2">Lifetime</button>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "18px" }}>
            <section className="card">
              <div className="lbl">Current listings</div>
              <div style={{ display: "flex", gap: "24px", marginTop: "12px" }}>
                <div>
                  <div
                    style={{
                      font: "400 44px 'Bebas Neue', Impact, sans-serif",
                      lineHeight: "1",
                      color: "var(--accent)",
                    }}
                  >
                    25
                  </div>
                  <div style={{ fontSize: "13px", color: "var(--muted)" }}>on eBay</div>
                </div>
                <div>
                  <div
                    style={{
                      font: "400 44px 'Bebas Neue', Impact, sans-serif",
                      lineHeight: "1",
                      color: "var(--accent)",
                    }}
                  >
                    31
                  </div>
                  <div style={{ fontSize: "13px", color: "var(--muted)" }}>for Whatnot</div>
                </div>
              </div>
              <div className="lbl" style={{ marginTop: "16px" }}>
                Impressions, last 90 days
              </div>
              <OutsideImpressions now={outside} />
            </section>
            <section className="card">
              <div className="lbl">Total sales, 90 days</div>
              <div
                style={{
                  font: "400 44px 'Bebas Neue', Impact, sans-serif",
                  lineHeight: "1",
                  color: "var(--accent)",
                  marginTop: "10px",
                }}
              >
                $3,250
              </div>
              <div style={{ fontSize: "14px", lineHeight: "1.7", marginTop: "6px" }}>
                eBay $2,140
                <br />
                Whatnot $780
                <br />
                Direct and shows $330
              </div>
              <div className="lbl" style={{ marginTop: "14px" }}>
                December goal
              </div>
              <div style={{ background: "var(--track)", borderRadius: "4px", height: "10px", marginTop: "6px" }}>
                <div style={{ background: "#16a34a", height: "10px", width: "100%", borderRadius: "4px" }}></div>
              </div>
              <div style={{ fontSize: "13px", marginTop: "4px" }}>$1,240 of $1,000 · goal hit</div>
            </section>
          </div>
          {/* BACKEND (to-do + sticky notes): tables tasks {id, owner, text, due, done, from_note} and notes {id, to, from, text, x, y, z}. Drag note into own to-do = POST /tasks (from_note) + DELETE note. Only the owner may move a note into their to-do (server checks). Overdue job: nightly, notifies the other two partners. Every change writes audit_log. */}
          <Problem error={recaps.error} />
          <div style={{ containerType: "inline-size" }}>
            <div className="todoGrid">
              {(v.members ?? []).map((m: Item, mIndex: number) => (
                <Fragment key={mIndex}>
                  <section
                    className="card"
                    style={{
                      padding: "0",
                      overflow: "hidden",
                      display: "flex",
                      flexDirection: "column",
                      borderTop: `5px solid ${m.color}`,
                    }}
                  >
                    <div data-todo={m.name} style={{ padding: "14px 16px 10px", minHeight: "150px" }}>
                      <div
                        style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}
                      >
                        <span
                          style={{
                            font: "400 24px 'Bebas Neue', Impact, sans-serif",
                            letterSpacing: ".05em",
                            color: "var(--ink)",
                          }}
                        >
                          {m.name}
                          {" to do "}
                          <span style={{ font: "600 12px Inter", color: "var(--muted)", letterSpacing: "0" }}>
                            {m.youTag}
                          </span>
                        </span>
                        <span className="chip" style={{ background: "var(--track)", color: "var(--muted2)" }}>
                          {m.count}
                          {" open"}
                        </span>
                      </div>
                      {(m.tasks ?? []).map((t: Item, tIndex: number) => (
                        <Fragment key={tIndex}>
                          <div className="todoRow">
                            <button
                              aria-label="Cross off"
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
                                    <span
                                      className="chip"
                                      style={{ background: t.dueBg, color: t.dueFg, whiteSpace: "normal" }}
                                    >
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
                                    <div style={{ fontSize: "12px", color: "#6b5200" }}>
                                      {"If it isn't crossed off by then, "}
                                      {t.others}
                                      {" get a notification."}
                                    </div>
                                    <button className="btn" onClick={t.save}>
                                      Save to my to-do
                                    </button>
                                  </div>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </Fragment>
                      ))}
                      <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "6px" }}>{m.dropHint}</div>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "8px 16px",
                        background: "#fbf6e8",
                        borderTop: "1px solid #eadfc2",
                      }}
                    >
                      <span className="lbl" style={{ color: "#8a6d1a" }}>
                        {"Sticky notes for "}
                        {m.name}
                      </span>
                      <span style={{ fontSize: "12px", color: "#8a6d1a" }}>{m.noteCount}</span>
                    </div>
                    <RecapNotes
                      recaps={recaps}
                      person={m.name}
                      open={(period) => v.openRecap(period, nobodyPicked ? m.name : v.me)}
                    />
                    <div className="board" data-board={m.name}>
                      {(m.notes ?? []).map((n: Item, nIndex: number) => (
                        <Fragment key={nIndex}>
                          <div
                            className={`sticky ${n.cls}`}
                            data-note={n.id}
                            onPointerDown={n.down}
                            style={css(n.style)}
                          >
                            {n.editing ? (
                              <>
                                <textarea
                                  autoFocus
                                  value={n.text ?? ""}
                                  onChange={n.setText}
                                  onBlur={n.finish}
                                  placeholder={`Write a note for ${m.name}…`}
                                  aria-label="Note text"
                                />
                              </>
                            ) : null}
                            {n.showText ? (
                              <>
                                <div style={{ whiteSpace: "pre-wrap", lineHeight: "1.3" }}>{n.text}</div>
                              </>
                            ) : null}
                            <div style={{ font: "600 10px Inter", opacity: ".7", marginTop: "6px" }}>
                              {"— "}
                              {n.from}
                            </div>
                          </div>
                        </Fragment>
                      ))}
                      <div
                        className="pad"
                        role="button"
                        aria-label="Drag out a new sticky note"
                        title="Drag onto the board to write a note"
                        onPointerDown={m.padDown}
                      >
                        + Note
                      </div>
                    </div>
                  </section>
                </Fragment>
              ))}
            </div>
          </div>
          <GameDayBanner />
        </main>
        <TrashCan bump={Number(v.trashBump ?? 0)} />
        <aside
          style={{
            flex: "1 1 260px",
            maxWidth: "320px",
            background: "var(--card)",
            borderLeft: "1px solid var(--line)",
            padding: "18px 16px",
            boxSizing: "border-box",
          }}
        >
          <div className="h2" style={{ fontSize: "18px" }}>
            Recent highlights and headlines
          </div>
          <div style={{ fontSize: "13px", color: "var(--muted)", margin: "4px 0 10px" }}>
            Posted automatically when a tracked metric is hit
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {currentHighlights(v.highlights ?? [], outside).map((h, hIndex) => (
              <Fragment key={hIndex}>
                <div
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: "10px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div style={{ fontSize: "14px", lineHeight: "1.4" }}>{h.text}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                      {h.date}
                      {h.example ? " · example" : ""}
                    </span>
                    {h.up ? (
                      <>
                        <svg
                          width="22"
                          height="22"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="#16a34a"
                          strokeWidth="3"
                          role="img"
                          aria-label="Good news"
                        >
                          <path d="M12 19V5M5 12l7-7 7 7"></path>
                        </svg>
                      </>
                    ) : null}
                    {h.down ? (
                      <>
                        <svg
                          width="22"
                          height="22"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="#dc2626"
                          strokeWidth="3"
                          role="img"
                          aria-label="Slipping"
                        >
                          <path d="M12 5v14M5 12l7 7 7-7"></path>
                        </svg>
                      </>
                    ) : null}
                  </div>
                </div>
              </Fragment>
            ))}
          </div>
          <div className="home-side-sales">
            <RecentSales sales={v.recentSales ?? []} />
          </div>
          <SideDecor side="right" />
        </aside>
      </div>
    </>
  );
}
