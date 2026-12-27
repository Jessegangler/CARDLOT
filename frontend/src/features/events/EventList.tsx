// The events: on now, coming up and done, with "New event", and the shows that still have to be wrapped up.

import { uses } from "../../lib/features";
import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { showOfEvent } from "../calendar/calendarApi";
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
  return [
    sold_cents === undefined ? sold : `${sold}, ${formatCents(sold_cents)}`,
    bought ? `${bought} bought or traded` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

interface EventLineProps {
  event: EventRow;
  busy?: boolean;
  onOpen: () => void;
}

function EventLine({ event, busy, onOpen }: EventLineProps) {
  const { type, id, name, place, date } = event;
  // Opening a show that is only on the calendar makes it a show.
  const cannotOpen = type === "card_show" && !id && !can("sell");
  return (
    <button className="events-row" disabled={busy || cannotOpen} onClick={onOpen}>
      <span className="events-day">{dayLabel(date, true)}</span>
      <span className="events-name">
        <b>{name}</b>
        <small>
          {[TYPES[type], type === "card_show" && place, !id && "On the calendar"].filter(Boolean).join(" · ")}
        </small>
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
        <EventLine key={event.id} event={event} onOpen={() => v.openEvents("whatnot", event.id)} />
      ))}
    </section>
  );
}

export function EventList({ v, onlyShows }: ViewProps & { onlyShows: boolean }) {
  const events = useLoad(loadEvents);
  const [adding, setAdding] = useState(false);
  // The id of the event being made, so trying again makes it once.
  const [clientId] = useState(newClientId);
  const opening = useAction();
  const open = (event: EventRow) => {
    // A stream that isn't done opens the page it is run from, a finished one its own page.
    if (event.type === "whatnot" && event.state === "done") v.openEvents("whatnot", event.id);
    else if (event.type === "whatnot") v.openEvents("whatnot");
    else if (event.id) v.openEvents("shows", event.id);
    else if (event.calendar_event_id) {
      const eventId = event.calendar_event_id;
      void opening.run(async () => v.openEvents("shows", await showOfEvent(eventId, event.date)));
    }
  };
  const shown = events.data?.filter((event) => !onlyShows || event.type === "card_show") ?? [];

  return (
    <>
      <div className="sales-tab-head">
        <h1 className="h2">{onlyShows ? "Card shows" : "Events"}</h1>
        {adding || !can("sell") ? null : (
          <button className="btn" onClick={() => (uses("in_person") ? setAdding(true) : v.openWhatnot())}>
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
          <div className="lbl events-or" hidden={!uses("whatnot")}>
            A Whatnot stream instead?{" "}
            <button className="btn2" onClick={v.openWhatnot}>
              Plan a stream
            </button>
          </div>
        </section>
      ) : null}
      {events.error || opening.error ? (
        <div role="alert" className="purchase-error">
          {events.error || opening.error}
        </div>
      ) : null}
      <ShowsToWrapUp v={v} />
      {events.loading && !events.data ? <div className="lbl">Loading…</div> : null}
      {events.data && shown.length === 0 ? (
        <section className="card">
          No events yet.{can("sell") ? " Make one with New event, today or ahead of time." : ""}
        </section>
      ) : null}
      {GROUPS.map(({ state, title }) => {
        const group = shown.filter((event) => event.state === state);
        if (group.length === 0) return null;
        return (
          <section key={state} className="card" aria-label={title}>
            <h2 className="lbl">{title}</h2>
            {group.map((event) => (
              <EventLine
                key={`${event.type}${event.id}-${event.calendar_event_id ?? ""}`}
                event={event}
                busy={opening.busy}
                onOpen={() => open(event)}
              />
            ))}
          </section>
        );
      })}
    </>
  );
}
