/**
 * A card show or stream on the calendar, and under "Up next" on Home (#150): "Start this show" on its day, "Go to the
 * show" while it runs, and what it made once it is finished. The show itself lives in Events (#273).
 */

import { useState } from "react";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadResults } from "../events/eventsApi";
import { PlayRecap } from "../events/PlayRecap";
import { signedCents } from "../inventory/dashboard/summaryLogic";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { dayLabel, todayLocal } from "../performance/dateRange";

export interface ShowOnCalendar {
  type: "show" | "stream";
  /** yyyy-mm-dd */
  day: string;
  /** Null until someone opens it from the calendar. */
  id: number | null;
  state: "planned" | "open" | "done";
  /** Opens it in Events. */
  open: () => Promise<void>;
}

export function CalendarShowButtons({ show, viewer }: { show: ShowOnCalendar; viewer: string }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const open = () => void run(show.open);
  const go = (label: string, className = "btn", onClick: () => void = open) => (
    <button className={className} disabled={busy} onClick={onClick}>
      {label}
    </button>
  );
  const isEarly = show.day > todayLocal();
  return (
    <div className="calendar-show">
      {show.type === "stream" ? (
        go("Open in Events", "btn2")
      ) : show.state === "open" ? (
        go("Go to the show")
      ) : show.state === "done" && show.id !== null ? (
        <>
          <Results showId={show.id} viewer={viewer} />
          {go("Open the show", "btn2")}
        </>
      ) : !can("sell") ? null : asking ? (
        <>
          <span>It&apos;s on {dayLabel(show.day)}. Start it early?</span>
          {go("Yes, start it")}
          {go("No", "btn2", () => setAsking(false))}
        </>
      ) : (
        go("Start this show", "btn", isEarly ? () => setAsking(true) : open)
      )}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}

function Results({ showId, viewer }: { showId: number; viewer: string }) {
  const { data, error } = useLoad(async () => (can("see_cost") ? loadResults(showId) : null), String(showId));
  if (!data) return error ? <span>{error}</span> : null;
  const { cards, total_cents } = data.sales;
  return (
    <>
      <span>
        {cards.toLocaleString("en-US")} {cards === 1 ? "card" : "cards"} sold, {formatCents(total_cents)} · profit{" "}
        {signedCents(data.profit_cents)}
      </span>
      {data.waiting_entries === 0 ? <PlayRecap showId={showId} viewer={viewer} /> : null}
    </>
  );
}
