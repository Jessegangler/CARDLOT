// Operations › History: everything that has happened in the business, newest first, grouped by day. Who did it,
// what, and an Open button that goes to the page it happened on. Filters by partner, by area and by words.
// One person repeating one step within the hour (listing 10 cards, approving 6 bank matches) is one line that
// opens to show each step (historyLogic.ts groupEvents).
// Reads the same log as Notifications › History (state.hist); every this.log() call lands here too.
// BACKEND (business history): GET /api/audit-log?who=&area=&q=&before= (paged), append-only.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { areaInfo, linkFor, type AppLink } from "./historyLinks";
import { byDay, dayHeading, filterHistory, groupEvents, timeLabel, type HistoryEvent } from "./historyLogic";
import "./history.css";

const PEOPLE = ["All", "Jesse", "Lucas", "Jaren", "CARDLOT"];
const COLORS: Record<string, string> = { Jesse: "#d7263d", Lucas: "#1f4fd1", Jaren: "#1f9d55", CARDLOT: "#6b7486" };
const AREAS = ["All", "Purchases", "Listings", "Sales", "Shipping", "Bookkeeping", "Inventory", "Mileage", "Tasks"];
const SHOWN = 60;

/** "Shipped the Wemby" reads "Jaren shipped the Wemby"; "eBay …" and "CL-…" keep their capitals. */
function asSentence(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

export function BusinessHistory({ v }: ViewProps) {
  const events = (v.bizHist ?? []) as HistoryEvent[];
  const goTo = v.goTo as (link: AppLink) => void;
  const [who, setWho] = useState("All");
  const [area, setArea] = useState("All");
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);

  const found = filterHistory(events, { who, area, q });
  const days = byDay(more ? found : found.slice(0, SHOWN));
  const thisMonth = events.filter((event) => event.ts.startsWith("2026-12"));
  const count = (cat: string) => thisMonth.filter((event) => event.cat === cat).length;

  return (
    <div className="biz-history">
      <div className="biz-history-tally">
        {["Purchases", "Listings", "Sales", "Shipping", "Bookkeeping"].map((cat) => (
          <button key={cat} className="card biz-tally" onClick={() => setArea(area === cat ? "All" : cat)}>
            <span aria-hidden="true">{areaInfo(cat).icon}</span>
            <b>{count(cat)}</b>
            <span className="lbl">{cat} in December</span>
          </button>
        ))}
      </div>

      <div className="card biz-history-filters">
        <label>
          <span className="lbl">Search</span>
          <input
            className="in"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="A card, a serial #, a payout, a person…"
          />
        </label>
        <div className="biz-chips">
          <span className="lbl">Who</span>
          {PEOPLE.map((person) => (
            <button
              key={person}
              className={person === who ? "chip biz-chip on" : "chip biz-chip"}
              aria-pressed={person === who}
              onClick={() => setWho(person)}
            >
              {person === "CARDLOT" ? "The app" : person}
            </button>
          ))}
        </div>
        <div className="biz-chips">
          <span className="lbl">Area</span>
          {AREAS.map((name) => (
            <button
              key={name}
              className={name === area ? "chip biz-chip on" : "chip biz-chip"}
              aria-pressed={name === area}
              onClick={() => setArea(name)}
            >
              {name === "All" ? "All" : `${areaInfo(name).icon} ${name}`}
            </button>
          ))}
        </div>
        <div className="lbl">
          {found.length} of {events.length} events · kept forever, nothing here can be edited or deleted
        </div>
      </div>

      {days.length === 0 ? <div className="card">Nothing matches.</div> : null}
      {days.map(({ day, events: list }) => (
        <section key={day} className="card biz-day">
          <h3>{dayHeading(day)}</h3>
          {groupEvents(list).map((event) => {
            const info = areaInfo(event.cat);
            const several = event.events.length > 1;
            return (
              <div key={event.id} className="biz-event">
                <span className="biz-time">{timeLabel(event.ts)}</span>
                <span className="biz-icon" aria-hidden="true">
                  {info.icon}
                </span>
                <div className="biz-text">
                  <b style={{ color: COLORS[event.who] ?? "var(--ink)" }}>
                    {event.who === "CARDLOT" ? "CARDLOT" : event.who}
                  </b>{" "}
                  {asSentence(event.text)}
                  {several ? (
                    <button className="biz-more" onClick={() => setOpened(opened === event.id ? null : event.id)}>
                      {opened === event.id ? "Hide" : `See all ${event.events.length}`}
                    </button>
                  ) : null}
                  {several && opened === event.id ? (
                    <ul className="biz-steps">
                      {event.events.map((step) => (
                        <li key={step.id}>
                          <span className="biz-time">{timeLabel(step.ts)}</span> {step.text}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <button className="biz-open" onClick={() => goTo(linkFor(event.cat, event.text))}>
                  {info.opens} ›
                </button>
              </div>
            );
          })}
        </section>
      ))}
      {found.length > SHOWN ? (
        <button className="btn2" onClick={() => setMore(!more)}>
          {more ? "Show fewer" : `Show all ${found.length}`}
        </button>
      ) : null}
    </div>
  );
}
