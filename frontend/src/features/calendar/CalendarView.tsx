// Rolling calendar: week, month, quarter and year views; add and change events, with repeats.
// The view only renders; every value and handler comes from the view model (v).

import { Fragment, useEffect, useRef, useState, type ReactNode, type RefCallback } from "react";
import "./calendar.css";
import type { Item, ViewProps } from "../../app/types";
import { css } from "../../lib/css";
import { useClickAway } from "../../lib/useClickAway";
import { useKeepFocus } from "../../lib/useKeepFocus";
import { useScreenSize } from "../../lib/useScreenSize";
import { can } from "../../lib/whoIsIn";
import { CalendarShowButtons } from "./CalendarShowButtons";
import { ReminderFields } from "./ReminderFields";

export function CalendarView({ v }: ViewProps) {
  // The open day and its Add event form close together. The form keeps what was typed for the next time it opens.
  const dayPanel = useClickAway(v.dayPanelOpen, v.closeDayPanel);
  // What was planned, started or finished in Events since.
  const isPhone = useScreenSize() === "phone";
  const refresh = v.refreshCalendar;
  useEffect(() => refresh?.(), [refresh]);
  return (
    <>
      <main className="page-main page-middle calendar-page">
        <section className="card" style={{ flex: "999 1 640px", minWidth: "0" }}>
          <div
            style={{
              margin: "-18px -18px 0",
              padding: "18px 22px",
              background: "#0a1f44",
              backgroundImage: "repeating-linear-gradient(135deg, transparent 0 22px, rgba(255,255,255,.05) 22px 44px)",
              borderRadius: "12px 12px 0 0",
              borderBottom: "6px solid #d7263d",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "10px",
              }}
            >
              <div>
                <div style={{ color: "#9fb4e8", font: "700 12px Inter", letterSpacing: ".14em" }}>Schedule</div>
                <h1
                  style={{
                    margin: "0",
                    font: "400 52px 'Bebas Neue', Impact, sans-serif",
                    letterSpacing: ".04em",
                    color: "#fff",
                    lineHeight: "1",
                    fontStyle: "italic",
                  }}
                >
                  {v.calTitle} <span style={{ color: "#ff5a6a" }}>{v.calYear}</span>
                </h1>
              </div>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                <button className="btn2" aria-label="Previous" onClick={v.calPrev}>
                  ‹
                </button>
                <button className="btn2" aria-label="Next" onClick={v.calNext}>
                  ›
                </button>
                <span style={{ width: "8px" }}></span>
                {(v.viewBtns ?? []).map((vItem: Item, vItemIndex: number) => (
                  <Fragment key={vItemIndex}>
                    <button className={vItem.cls} onClick={vItem.go}>
                      {vItem.label}
                    </button>
                  </Fragment>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <div
                style={{
                  background: "var(--card)",
                  borderRadius: "10px",
                  padding: "8px 14px",
                  minWidth: "96px",
                  borderBottom: "5px solid var(--ink)",
                  boxShadow: "var(--raised-rim), var(--raised-shadow)",
                }}
              >
                <div
                  style={{ font: "400 44px 'Bebas Neue', Impact, sans-serif", lineHeight: "1", color: "var(--ink)" }}
                >
                  {v.statTotal}
                </div>
                <div style={{ font: "800 11px Inter", letterSpacing: ".1em", color: "var(--ink)" }}>
                  {"EVENTS "}
                  {v.statPeriod}
                </div>
              </div>
              {(v.stats ?? []).map((t: Item, tIndex: number) => (
                <Fragment key={tIndex}>
                  <div
                    style={{
                      background: "var(--card)",
                      borderRadius: "10px",
                      padding: "8px 14px",
                      minWidth: "96px",
                      borderBottom: `5px solid ${t.color}`,
                      boxShadow: "var(--raised-rim), var(--raised-shadow)",
                    }}
                  >
                    <div style={{ font: "400 44px 'Bebas Neue', Impact, sans-serif", lineHeight: "1", color: t.color }}>
                      {t.n}
                    </div>
                    <div style={{ font: "800 11px Inter", letterSpacing: ".1em", color: "var(--ink)" }}>{t.label}</div>
                  </div>
                </Fragment>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginTop: "14px" }}>
            <span className="lbl">Show:</span>
            {(v.filters ?? []).map((f: Item, fIndex: number) => (
              <Fragment key={fIndex}>
                <button
                  className="cal-filter"
                  onClick={f.toggle}
                  aria-pressed={f.on}
                  style={{
                    border: `2px solid ${f.bg}`,
                    background: f.chipBg,
                    color: f.chipFg,
                    borderRadius: "999px",
                    padding: "6px 12px",
                    font: "700 12px Inter",
                    cursor: "pointer",
                  }}
                >
                  {f.label}
                </button>
              </Fragment>
            ))}
          </div>
          <div style={{ position: "relative" }}>
            {v.vMonth ? (
              <>
                <div className="cal-grid cal-day-names">
                  <div style={{ color: "#d7263d" }}>Sun</div>
                  <div>Mon</div>
                  <div>Tue</div>
                  <div>Wed</div>
                  <div>Thu</div>
                  <div>Fri</div>
                  <div style={{ color: "#d7263d" }}>Sat</div>
                </div>
                <div className="cal-grid">
                  {(v.cells ?? []).map((d: Item, dIndex: number) => (
                    <Fragment key={dIndex}>
                      <div
                        role={d.n ? "button" : undefined}
                        tabIndex={d.n ? 0 : undefined}
                        onClick={d.pick}
                        onDoubleClick={d.dbl}
                        onKeyDown={(event) => {
                          // Only the day itself: its panel has buttons of its own.
                          if (event.target !== event.currentTarget || !["Enter", " "].includes(event.key)) return;
                          event.preventDefault();
                          d.pick();
                        }}
                        aria-label={d.aria || undefined}
                        aria-pressed={d.n ? d.cls.includes("picked") : undefined}
                        className={d.cls}
                      >
                        <span>{d.n}</span>
                        {(d.ev ?? []).map((e: Item, eIndex: number) => (
                          <Fragment key={eIndex}>
                            <span className="cal-event" style={{ background: e.bg, color: e.fg }}>
                              <span style={{ display: "block", fontWeight: "800" }}>{e.time}</span>
                              {e.short}
                              {e.hasShort ? (
                                <>
                                  <span style={{ display: "block", fontWeight: "500", fontStyle: "italic" }}>
                                    {e.notes}
                                  </span>
                                </>
                              ) : null}
                              {e.hasLong ? (
                                <>
                                  <br />
                                  <span className="notePill" role="button" onClick={e.openDay}>
                                    📝 Notes ▸
                                  </span>
                                </>
                              ) : null}
                            </span>
                          </Fragment>
                        ))}
                        {d.isOpen ? (
                          <>
                            <div ref={dayPanel} className={d.popCls} onClick={v.stop} onDoubleClick={v.stop}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <span
                                  style={{
                                    font: "400 30px 'Bebas Neue', Impact, sans-serif",
                                    letterSpacing: ".05em",
                                    color: "var(--ink)",
                                    lineHeight: "1",
                                  }}
                                >
                                  {d.popTitle}
                                </span>
                                <button
                                  className="btn2"
                                  aria-label="Close day"
                                  onClick={d.close}
                                  style={{ minHeight: "32px", padding: "4px 10px" }}
                                >
                                  ×
                                </button>
                              </div>
                              {(d.ev ?? []).map((e: Item, eIndex: number) => (
                                <Fragment key={eIndex}>
                                  <div
                                    style={{
                                      borderLeft: `5px solid ${e.bg}`,
                                      background: "var(--soft)",
                                      borderRadius: "6px",
                                      padding: "6px 8px",
                                    }}
                                  >
                                    <div style={{ font: "800 12px Inter", color: "var(--ink)" }}>
                                      {e.time}
                                      {" · "}
                                      {e.title}
                                    </div>
                                    <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                                      {[e.type, e.repeatText, e.location].filter(Boolean).join(" · ")}
                                    </div>
                                    {e.notes ? (
                                      <>
                                        <div
                                          style={{
                                            fontSize: "12px",
                                            lineHeight: "1.4",
                                            color: "var(--text)",
                                            marginTop: "4px",
                                            whiteSpace: "pre-wrap",
                                          }}
                                        >
                                          {"📝 "}
                                          {e.notes}
                                        </div>
                                      </>
                                    ) : null}
                                  </div>
                                </Fragment>
                              ))}
                              {d.noEv ? (
                                <>
                                  <div style={{ fontSize: "13px", color: "var(--muted)" }}>
                                    Nothing on this day yet.
                                  </div>
                                </>
                              ) : null}
                              <button
                                hidden={!can("team")}
                                className={d.addCls}
                                onClick={d.add}
                                style={{ marginTop: "auto", position: "relative", overflow: "hidden" }}
                              >
                                + Add event
                              </button>
                            </div>
                          </>
                        ) : null}
                      </div>
                    </Fragment>
                  ))}
                </div>
                <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "10px" }}>
                  {isPhone
                    ? "Tap a day. What is on it shows below."
                    : "Click a day to focus it. Double-click a day to open it and add an event. Click a 📝 Notes tag to read long notes."}
                </div>
              </>
            ) : null}
            {v.vWeek ? (
              <>
                <div className="cal-grid cal-week">
                  {(v.week ?? []).map((w: Item, wIndex: number) => (
                    <Fragment key={wIndex}>
                      <button onClick={w.pick} onDoubleClick={w.dbl} className={w.cls}>
                        <span
                          style={{
                            font: "400 18px 'Bebas Neue', Impact, sans-serif",
                            letterSpacing: ".08em",
                            color: "var(--accent)",
                          }}
                        >
                          {w.dow}
                        </span>
                        <span style={{ font: "400 34px 'Bebas Neue', Impact, sans-serif", lineHeight: "1" }}>
                          {w.n}
                        </span>
                        {(w.ev ?? []).map((e: Item, eIndex: number) => (
                          <Fragment key={eIndex}>
                            <span
                              style={{
                                background: e.bg,
                                color: e.fg,
                                borderRadius: "6px",
                                padding: "6px",
                                font: "700 12px Inter, sans-serif",
                                lineHeight: "1.3",
                                whiteSpace: "normal",
                                textAlign: "left",
                              }}
                            >
                              {e.title}
                              <br />
                              <span style={{ fontWeight: "500" }}>{e.time}</span>
                              {e.notes ? (
                                <>
                                  <span
                                    style={{
                                      display: "block",
                                      fontWeight: "500",
                                      fontStyle: "italic",
                                      marginTop: "4px",
                                    }}
                                  >
                                    {"📝 "}
                                    {e.notes}
                                  </span>
                                </>
                              ) : null}
                            </span>
                          </Fragment>
                        ))}
                      </button>
                    </Fragment>
                  ))}
                </div>
              </>
            ) : null}
            {v.showForm ? (
              <>
                <EventWindow part={dayPanel} className={v.formCls} label={v.isEditing ? "Change event" : "Add event"}>
                  <div
                    className={v.shineCls}
                    style={{
                      position: "relative",
                      overflow: "hidden",
                      background: "#0a1f44",
                      backgroundImage:
                        "repeating-linear-gradient(135deg, transparent 0 18px, rgba(255,255,255,.06) 18px 36px)",
                      color: "#fff",
                      padding: "16px 18px",
                      borderBottom: "5px solid #d7263d",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "10px",
                    }}
                  >
                    <div>
                      <div style={{ color: "#9fb4e8", font: "700 11px Inter", letterSpacing: ".16em" }}>
                        {v.isEditing ? "CHANGE EVENT" : "NEW EVENT"}
                      </div>
                      <div
                        style={{
                          font: "400 36px 'Bebas Neue', Impact, sans-serif",
                          fontStyle: "italic",
                          letterSpacing: ".04em",
                          lineHeight: "1",
                        }}
                      >
                        {v.formDateLong}
                      </div>
                    </div>
                    <button
                      aria-label="Close form"
                      onClick={v.cancelAdd}
                      style={{
                        background: "rgba(255,255,255,.12)",
                        color: "#fff",
                        border: "1px solid rgba(255,255,255,.35)",
                        borderRadius: "8px",
                        width: "44px",
                        height: "44px",
                        font: "700 18px Inter",
                        cursor: "pointer",
                      }}
                    >
                      ×
                    </button>
                  </div>
                  <div style={{ padding: "16px 18px", display: "grid", gap: "14px" }}>
                    <input
                      className="in"
                      value={v.f.title}
                      onChange={(e) => v.setF({ title: e.target.value })}
                      placeholder="Event name, e.g. Whatnot stream"
                      aria-label="Event name"
                      style={{ font: "600 18px Inter, sans-serif", borderWidth: "2px" }}
                    />
                    {v.isEditing ? (
                      <label>
                        <span className="lbl">{v.f.rep === "none" ? "Day" : "First day"}</span>
                        <input className="in" type="date" value={v.formDay} onChange={v.setFormDay} />
                      </label>
                    ) : null}
                    <div>
                      <span className="lbl">Type</span>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "6px" }}>
                        {(v.typeChips ?? []).map((t: Item, tIndex: number) => (
                          <Fragment key={tIndex}>
                            <button className="tchip" aria-pressed={t.on} onClick={t.pick} style={css(t.style)}>
                              {t.label}
                            </button>
                          </Fragment>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: "8px" }}>
                      <label>
                        <span className="lbl">Starts</span>
                        <input
                          className="in"
                          value={v.f.time}
                          disabled={v.f.allDay}
                          onChange={(e) => v.setF({ time: e.target.value })}
                          placeholder="7:00 PM"
                        />
                      </label>
                      <label>
                        <span className="lbl">Ends</span>
                        <input
                          className="in"
                          value={v.f.end}
                          disabled={v.f.allDay}
                          onChange={(e) => v.setF({ end: e.target.value })}
                          placeholder="9:00 PM"
                        />
                      </label>
                    </div>
                    <label style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "14px" }}>
                      <input
                        type="checkbox"
                        checked={v.f.allDay}
                        onChange={(e) => v.setF({ allDay: e.target.checked })}
                      />
                      {" All day"}
                    </label>
                    <div>
                      <span className="lbl">Repeats</span>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "6px" }}>
                        {(v.repChips ?? []).map((r: Item, rIndex: number) => (
                          <Fragment key={rIndex}>
                            <button className="tchip" aria-pressed={r.on} onClick={r.pick} style={css(r.style)}>
                              {r.label}
                            </button>
                          </Fragment>
                        ))}
                      </div>
                    </div>
                    {v.showDays ? (
                      <>
                        <div>
                          <span className="lbl">On these days</span>
                          <div style={{ display: "flex", gap: "6px", marginTop: "6px", flexWrap: "wrap" }}>
                            {(v.dayBtns ?? []).map((b: Item, bIndex: number) => (
                              <Fragment key={bIndex}>
                                <button
                                  onClick={b.toggle}
                                  aria-pressed={b.on}
                                  style={{
                                    width: "44px",
                                    height: "44px",
                                    borderRadius: "999px",
                                    border: "2px solid #1f4fd1",
                                    background: b.bg,
                                    color: b.fg,
                                    font: "800 12px Inter",
                                    cursor: "pointer",
                                  }}
                                >
                                  {b.l}
                                </button>
                              </Fragment>
                            ))}
                          </div>
                        </div>
                      </>
                    ) : null}
                    {v.showEnds ? (
                      <>
                        <label>
                          <span className="lbl">Stops repeating</span>
                          <select className="in" value={v.f.stop} onChange={(e) => v.setF({ stop: e.target.value })}>
                            <option value="never">Never</option>
                            <option value="date">On a date</option>
                            <option value="count">After a number of times</option>
                          </select>
                        </label>
                        {v.f.stop === "date" ? (
                          <label>
                            <span className="lbl">Last day</span>
                            <input
                              className="in"
                              type="date"
                              value={v.f.stopDate}
                              onChange={(e) => v.setF({ stopDate: e.target.value })}
                            />
                          </label>
                        ) : null}
                        {v.f.stop === "count" ? (
                          <label>
                            <span className="lbl">How many times</span>
                            <input
                              className="in"
                              inputMode="numeric"
                              value={v.f.stopCount}
                              onChange={(e) => v.setF({ stopCount: e.target.value })}
                            />
                          </label>
                        ) : null}
                      </>
                    ) : null}
                    <label>
                      <span className="lbl">Location</span>
                      <input
                        className="in"
                        value={v.f.location}
                        onChange={(e) => v.setF({ location: e.target.value })}
                        placeholder="Optional"
                      />
                    </label>{" "}
                    <label>
                      <span className="lbl">Notes</span>
                      <textarea
                        className="in"
                        rows={3}
                        value={v.f.notes}
                        onChange={(e) => v.setF({ notes: e.target.value })}
                        placeholder="Shows on the calendar. Long notes fold into a Notes tag."
                        style={{ resize: "vertical" }}
                      />
                    </label>
                    <ReminderFields reminders={v.f.reminders} onChange={(reminders) => v.setF({ reminders })} />
                    {v.formProblem ? (
                      <div role="alert" style={{ color: "#d7263d", fontSize: "13px", fontWeight: "700" }}>
                        {v.formProblem}
                      </div>
                    ) : null}
                    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)", gap: "8px" }}>
                      <button className="btn2" onClick={v.cancelAdd}>
                        Cancel
                      </button>
                      <button className="btn" onClick={v.saveEvent}>
                        {v.isEditing ? "Save changes" : "Save event"}
                      </button>
                    </div>
                  </div>
                </EventWindow>
              </>
            ) : null}
          </div>
          {v.vMinis ? (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(auto-fill, minmax(${v.miniMin}, 1fr))`,
                  gap: "14px",
                  marginTop: "14px",
                }}
              >
                {(v.minis ?? []).map((mm: Item, mmIndex: number) => (
                  <Fragment key={mmIndex}>
                    <button
                      onClick={mm.open}
                      style={{
                        textAlign: "left",
                        background: "var(--card)",
                        border: "2px solid var(--line)",
                        boxShadow: "var(--raised-rim), var(--raised-box)",
                        borderRadius: "12px",
                        padding: "12px",
                        cursor: "pointer",
                        fontFamily: "Inter, sans-serif",
                        color: "var(--ink)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                        <span style={{ font: "400 26px 'Bebas Neue', Impact, sans-serif", letterSpacing: ".05em" }}>
                          {mm.name}
                        </span>
                        <span className="chip" style={{ background: mm.countBg, color: "#fff" }}>
                          {mm.count}
                          {" events"}
                        </span>
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
                          gap: "2px",
                          marginTop: "8px",
                          fontSize: v.miniFont,
                          textAlign: "center",
                        }}
                      >
                        {(mm.days ?? []).map((md: Item, mdIndex: number) => (
                          <Fragment key={mdIndex}>
                            <span
                              style={{
                                padding: "3px 0",
                                borderRadius: "4px",
                                background: md.bg,
                                color: md.fg,
                                fontWeight: md.w,
                              }}
                            >
                              {md.n}
                            </span>
                          </Fragment>
                        ))}
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "8px" }}>{mm.summary}</div>
                    </button>
                  </Fragment>
                ))}
              </div>
              <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "10px" }}>
                Click a month to open it.
              </div>
            </>
          ) : null}
        </section>
        <aside className="cal-side">
          <section className="card">
            <div className="lbl">{v.selDayLabel}</div>
            {(v.selEvents ?? []).map((e: Item, eIndex: number) => (
              <Fragment key={eIndex}>
                <div
                  style={{
                    borderTop: "1px solid var(--track)",
                    padding: "10px 0",
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "8px",
                    alignItems: "center",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "14px", fontWeight: "700" }}>
                      <span
                        style={{
                          display: "inline-block",
                          width: "10px",
                          height: "10px",
                          borderRadius: "3px",
                          background: e.bg,
                          marginRight: "6px",
                        }}
                      ></span>
                      {e.title}
                    </div>
                    <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                      {[e.time, e.repeatText, e.location].filter(Boolean).join(" · ")}
                    </div>
                    {e.notes ? (
                      <>
                        <div style={{ fontSize: "12px", color: "var(--muted2)", marginTop: "4px", lineHeight: "1.4" }}>
                          {"📝 "}
                          {e.notes}
                        </div>
                      </>
                    ) : null}
                    {e.show ? <CalendarShowButtons show={e.show} viewer={v.me} /> : null}
                  </div>
                  {e.canEdit ? (
                    <div style={{ display: "flex", gap: "4px" }}>
                      <button className="btn2" style={{ padding: "6px 10px" }} onClick={e.edit}>
                        Edit
                      </button>
                      <DeleteButton label={e.delLabel} isSeries={e.isSeries} del={e.del} />
                    </div>
                  ) : null}
                </div>
              </Fragment>
            ))}
            {v.noEvents ? (
              <>
                <div style={{ fontSize: "14px", color: "var(--muted)", paddingTop: "8px" }}>Nothing on this day.</div>
              </>
            ) : null}
          </section>
          <section
            className="card"
            hidden={!can("team")}
            style={{ display: "flex", flexDirection: "column", gap: "10px" }}
          >
            <div>
              <div className="lbl" style={{ color: "#d7263d" }}>
                Add event
              </div>
              <div style={{ fontSize: "13px", color: "var(--muted)", marginTop: "2px" }}>
                {"on "}
                {v.formDateText}
                {isPhone ? null : " · or double-click any day"}
              </div>
            </div>
            <button
              className={`btn ${v.shineCls}`}
              onClick={v.startAddSel}
              style={{ position: "relative", overflow: "hidden", width: "100%" }}
            >
              + Add event
            </button>
          </section>
        </aside>
      </main>
    </>
  );
}

/** The window with the form. On a computer it lies beside the day, on a phone it fills the screen. */
function EventWindow(props: { part: RefCallback<HTMLElement>; className: string; label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useKeepFocus(box);
  // It belongs to the opened day: a click in it doesn't close either.
  const { part } = props;
  useEffect(() => part(box.current), [part]);
  return (
    <div ref={box} className={props.className} role="dialog" aria-label={props.label} tabIndex={-1}>
      {props.children}
    </div>
  );
}

/** A series goes in one click with all its days, so that one asks first. */
function DeleteButton({ label, isSeries, del }: { label: string; isSeries: boolean; del: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      className="btn2"
      style={{ padding: "6px 10px" }}
      onClick={isSeries && !asking ? () => setAsking(true) : del}
    >
      {asking ? "Yes, delete every day of it" : label}
    </button>
  );
}
