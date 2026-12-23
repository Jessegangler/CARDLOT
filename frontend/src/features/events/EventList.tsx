// The events: on now, coming up and done, with "New event", and the shows that still have to be wrapped up.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { useLoad } from "../bookkeeping/useLoad";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { newClientId } from "../inventory/showMode/showModeLogic";
import { dayLabel } from "../performance/dateRange";
import { loadEvents, planShow, type EventRow } from "./eventsApi";
import { PlanForm } from "./PlanForm";
import { ShowsToWrapUp } from "./ShowsToWrapUp";

const GROUPS = [
  { state: "open", title: "On now" },
  { state: "planned", title: "Coming up" },
  { state: "done", title: "Done" },
];
const TYPES = { card_show: "Card show", whatnot: "Whatnot stream" };

function figures({ type, state, sales, sold_cents, bought }: EventRow): string {
  if (state === "planned") return "";
  const sold = type === "whatnot" ? `${sales} sold` : `${sales} ${sales === 1 ? "sale" : "sales"}`;
  return [`${sold}, ${formatCents(sold_cents)}`, bought ? `${bought} bought or traded` : ""]
    .filter(Boolean)
    .join(" · ");
}

/** A stream that isn't done opens the page it is run from, and any other event its own page. */
function EventLine({ v, event }: ViewProps & { event: EventRow }) {
  const { type, id, state, name, place, date } = event;
  const open = () => {
    if (type === "card_show") v.openEvents("shows", id);
    else if (state === "done") v.openEvents("whatnot", id);
    else v.openEvents("whatnot");
  };
  return (
    <button className="events-row" onClick={open}>
      <span className="events-day">{dayLabel(date, true)}</span>
      <span className="events-name">
        <b>{name}</b>
        <small>{[TYPES[type], type === "card_show" && place].filter(Boolean).join(" · ")}</small>
      </span>
      <span>{figures(event)}</span>
    </button>
  );
}

/** Under the stream page: the streams that are done, to look back at. */
export function FinishedStreams({ v }: ViewProps) {
  const events = useLoad(loadEvents, String(v.cardsAdded));
  const done = events.data?.filter(({ type, state }) => type === "whatnot" && state === "done") ?? [];
  if (events.error) return <div className="purchase-error">{events.error}</div>;
  if (done.length === 0) return null;
  return (
    <section className="card" aria-label="Finished streams">
      <h2 className="lbl">Finished streams</h2>
      {done.map((event) => (
        <EventLine key={event.id} v={v} event={event} />
      ))}
    </section>
  );
}

export function EventList({ v, onlyShows }: ViewProps & { onlyShows: boolean }) {
  const events = useLoad(loadEvents);
  const [adding, setAdding] = useState(false);
  // The id of the event being made, so trying again makes it once.
  const [clientId] = useState(newClientId);
  const shown = events.data?.filter((event) => !onlyShows || event.type === "card_show") ?? [];

  return (
    <>
      <div className="sales-tab-head">
        <h1 className="h2">{onlyShows ? "Card shows" : "Events"}</h1>
        {adding ? null : (
          <button className="btn" onClick={() => setAdding(true)}>
            New event
          </button>
        )}
      </div>
      {adding ? (
        <section className="card" aria-label="New event">
          <PlanForm
            save="Create the card show"
            onSave={async (plan) => v.openEvents("shows", (await planShow(clientId, plan)).id)}
            onCancel={() => setAdding(false)}
          />
          <div className="lbl events-or">
            A Whatnot stream instead?{" "}
            <button className="btn2" onClick={v.openWhatnot}>
              Plan a stream
            </button>
          </div>
        </section>
      ) : null}
      {events.error ? (
        <div role="alert" className="purchase-error">
          {events.error}
        </div>
      ) : null}
      <ShowsToWrapUp v={v} />
      {events.loading && !events.data ? <div className="lbl">Loading…</div> : null}
      {events.data && shown.length === 0 ? (
        <section className="card">No events yet. Make one with New event, today or ahead of time.</section>
      ) : null}
      {GROUPS.map(({ state, title }) => {
        const group = shown.filter((event) => event.state === state);
        if (group.length === 0) return null;
        return (
          <section key={state} className="card" aria-label={title}>
            <h2 className="lbl">{title}</h2>
            {group.map((event) => (
              <EventLine key={`${event.type}${event.id}`} v={v} event={event} />
            ))}
          </section>
        );
      })}
    </>
  );
}
