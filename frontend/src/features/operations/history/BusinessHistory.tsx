// Operations › History: everything that has happened in the business, newest first, grouped by day. Who did it,
// what, and an Open button that goes to the page it happened on. Filters by partner, by area and by words.
// One person repeating one step within the hour (listing 10 cards, approving 6 bank matches) is one line that
// opens to show each step (historyLogic.ts groupEvents).
// Reads the server's audit log (historyApi.ts), as Notifications › History does.

import { useCallback, useState } from "react";
import { ownerColor } from "../../../lib/owners";
import type { ViewProps } from "../../../app/types";
import { useLoad } from "../../bookkeeping/useLoad";
import { ShowRecap } from "../../events/PlayRecap";
import { todayLocal } from "../../performance/dateRange";
import { loadHistory, useHistory } from "./historyApi";
import { areaInfo, HISTORY_AREAS, linkFor, type AppLink } from "./historyLinks";
import { byDay, dayHeading, groupEvents, timeLabel } from "./historyLogic";
import "./history.css";

/** Steps the app took by itself. */
const APP = "CARDLOT";
const APP_COLOR = "#6b7486";
const TALLIED = HISTORY_AREAS.slice(0, 5);

/** "Shipped the Wemby" reads "Jaren shipped the Wemby"; "eBay …" and "CL-…" keep their capitals. */
function asSentence(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

export function BusinessHistory({ v }: ViewProps) {
  const goTo = v.goTo as (link: AppLink) => void;
  const [who, setWho] = useState("");
  const [area, setArea] = useState("");
  const [q, setQ] = useState("");
  const [playing, setPlaying] = useState<number | null>(null);
  const stop = useCallback(() => setPlaying(null), []);
  const [opened, setOpened] = useState<string | null>(null);

  const { page, events, loading, error, loadMore } = useHistory({ q, who, area });
  const today = todayLocal();
  const monthName = new Date().toLocaleDateString("en-US", { month: "long" });
  const thisMonth = useLoad(() => loadHistory({ from: `${today.slice(0, 7)}-01` }, 1), today);
  const total = page?.total ?? 0;
  const filtered = Boolean(q.trim() || who || area);

  return (
    <div className="biz-history">
      <div className="biz-history-tally">
        {TALLIED.map((cat) => (
          <button key={cat} className="card biz-tally" onClick={() => setArea(area === cat ? "" : cat)}>
            <span aria-hidden="true">{areaInfo(cat).icon}</span>
            <b>{thisMonth.data ? (thisMonth.data.areaCounts[cat] ?? 0) : "–"}</b>
            <span className="lbl">
              {cat} steps in {monthName}
            </span>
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
            placeholder="A serial #, an entry, a person…"
          />
        </label>
        <div className="biz-chips">
          <span className="lbl">Who</span>
          {["", ...(page?.people ?? [])].map((person) => (
            <button
              key={person || "all"}
              className={person === who ? "chip biz-chip on" : "chip biz-chip"}
              aria-pressed={person === who}
              onClick={() => setWho(person)}
            >
              {person || "All"}
            </button>
          ))}
        </div>
        <div className="biz-chips">
          <span className="lbl">Area</span>
          {["", ...HISTORY_AREAS].map((name) => (
            <button
              key={name || "all"}
              className={name === area ? "chip biz-chip on" : "chip biz-chip"}
              aria-pressed={name === area}
              onClick={() => setArea(name)}
            >
              {name ? `${areaInfo(name).icon} ${name}` : "All"}
            </button>
          ))}
        </div>
        <div className="lbl">
          {total} {total === 1 ? "event" : "events"} · kept forever, nothing here can be edited or deleted
        </div>
      </div>

      {error ? (
        <div className="card" role="alert">
          {error}
        </div>
      ) : null}
      {events.length === 0 && !error ? (
        <div className="card">
          {loading ? "Loading…" : filtered ? "Nothing matches." : "Nothing has been done in CARDLOT yet."}
        </div>
      ) : null}
      {byDay(events).map(({ day, events: list }) => (
        <section key={day} className="card biz-day">
          <h3>{dayHeading(day)}</h3>
          {groupEvents(list).map((event) => {
            const info = areaInfo(event.cat);
            const { cardShowId, recap } = event.events[0];
            const several = event.events.length > 1;
            return (
              <div key={event.id} className="biz-event">
                <span className="biz-time">{timeLabel(event.ts)}</span>
                <span className="biz-icon" aria-hidden="true">
                  {info.icon}
                </span>
                <div className="biz-text">
                  <b style={{ color: event.who === APP ? APP_COLOR : (ownerColor(event.who) ?? "var(--ink)") }}>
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
                {cardShowId && recap ? (
                  <button className="biz-open" onClick={() => setPlaying(cardShowId)}>
                    🎉 Recap ›
                  </button>
                ) : (
                  <button className="biz-open" onClick={() => goTo(linkFor(event.cat, event.text, cardShowId))}>
                    {cardShowId ? "Event" : info.opens} ›
                  </button>
                )}
              </div>
            );
          })}
        </section>
      ))}
      {playing ? <ShowRecap showId={playing} viewer={v.me} close={stop} /> : null}
      {events.length < total && !loading ? (
        <button className="btn2" onClick={() => void loadMore()}>
          Show older ({total - events.length} more)
        </button>
      ) : null}
    </div>
  );
}
