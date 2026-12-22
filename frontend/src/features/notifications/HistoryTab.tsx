// Notifications › History: everything that was done in the app, as a table with dates to filter by. The same audit log
// as Operations › History, which groups it by day (operations/history).

import { useState } from "react";
import { useHistory } from "../operations/history/historyApi";
import { areaInfo, HISTORY_AREAS } from "../operations/history/historyLinks";
import { timeLabel } from "../operations/history/historyLogic";
import { dayLabel } from "../performance/dateRange";
import "../operations/history/history.css";

export function HistoryTab() {
  const [q, setQ] = useState("");
  const [area, setArea] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { page, events, loading, error, loadMore } = useHistory({ q, area, from, to });
  const total = page?.total ?? 0;
  const filtered = Boolean(q.trim() || area || from || to);

  return (
    <>
      <div className="card biz-history-filters">
        <div className="history-search">
          <label>
            <span className="lbl">Search</span>
            <input
              className="in"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="A serial #, an entry, a person…"
            />
          </label>
          <label>
            <span className="lbl">From</span>
            <input className="in" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            <span className="lbl">To</span>
            <input className="in" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <div className="biz-chips">
          <span className="lbl">Type</span>
          {["", ...HISTORY_AREAS].map((name) => (
            <button
              key={name || "all"}
              className={name === area ? "chip biz-chip on" : "chip biz-chip"}
              aria-pressed={name === area}
              onClick={() => setArea(name)}
            >
              {name || "All"}
            </button>
          ))}
        </div>
        <div className="lbl">
          {total} {total === 1 ? "event" : "events"} · kept forever, nothing here can be edited or deleted
        </div>
      </div>
      <div className="card history-table">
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
            {events.map((event) => (
              <tr key={event.id}>
                <td>
                  {dayLabel(event.ts.slice(0, 10), true)}, {timeLabel(event.ts)}
                </td>
                <td>
                  {areaInfo(event.cat).icon} {event.cat}
                </td>
                <td>{event.who}</td>
                <td>{event.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {error ? (
          <p role="alert">{error}</p>
        ) : events.length === 0 ? (
          <p>{loading ? "Loading…" : filtered ? "Nothing matches." : "Nothing has been done in CARDLOT yet."}</p>
        ) : null}
      </div>
      {events.length < total && !loading ? (
        <button className="btn2" onClick={() => void loadMore()}>
          Show older ({total - events.length} more)
        </button>
      ) : null}
    </>
  );
}
