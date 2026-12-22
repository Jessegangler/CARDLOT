// The events: on now, coming up and done, with "New event", and what waits for Jesse to post.

import { useState } from "react";
import type { ViewProps } from "../../app/types";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { loadWaiting, postAll } from "../inventory/showMode/showModeApi";
import { newClientId } from "../inventory/showMode/showModeLogic";
import { WaitingShows } from "../inventory/showMode/WaitingShows";
import { dayLabel } from "../performance/dateRange";
import { loadEvents, planShow, type EventRow } from "./eventsApi";
import { PlanForm } from "./PlanForm";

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

export function EventList({ v, onlyShows }: ViewProps & { onlyShows: boolean }) {
  const events = useLoad(loadEvents);
  const waiting = useLoad(loadWaiting);
  const { busy, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  // The id of the event being made, so trying again makes it once.
  const [clientId] = useState(newClientId);
  const shown = events.data?.filter((event) => !onlyShows || event.type === "card_show") ?? [];
  const problem = events.error || waiting.error || error;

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
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      <WaitingShows
        shows={waiting.data ?? []}
        isApprover={v.role === "approver"}
        busy={busy}
        onPostAll={(showId) => void run(() => postAll(showId), waiting.reload)}
      />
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
            {group.map((event) => {
              const text = (
                <>
                  <span className="events-day">{dayLabel(event.date, true)}</span>
                  <span className="events-name">
                    <b>{event.name}</b>
                    <small>
                      {[TYPES[event.type], event.type === "card_show" && event.place].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                  <span>{figures(event)}</span>
                </>
              );
              // The stream page only has the streams that aren't done.
              return event.type === "whatnot" && event.state === "done" ? (
                <div key={`w${event.id}`} className="events-row">
                  {text}
                </div>
              ) : (
                <button
                  key={`${event.type}${event.id}`}
                  className="events-row"
                  onClick={() => (event.type === "whatnot" ? v.openEvents("whatnot") : v.openEvents("shows", event.id))}
                >
                  {text}
                </button>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
