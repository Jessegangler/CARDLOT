// Events (#273): every card show and Whatnot stream, and the page of one card show.

import type { ViewProps } from "../../app/types";
import { WhatnotStreamTab } from "../inventory/whatnot/WhatnotStreamTab";
import { CardShowPage } from "./CardShowPage";
import { EventList, FinishedStreams } from "./EventList";
import { FinishedStream } from "./FinishedStream";
import "../inventory/inventory.css";
import "./events.css";

const TABS = [
  ["all", "All events"],
  ["shows", "Card shows"],
  ["whatnot", "Whatnot streams"],
];

export function EventsView({ v }: ViewProps) {
  const { tab, showId } = v.eventsPage;
  if (showId && tab === "whatnot") {
    return (
      <main className="events-main">
        <FinishedStream key={showId} v={v} showId={showId} />
      </main>
    );
  }
  // A card show takes the whole width: at a booth the screen is a tablet.
  if (showId) {
    return (
      <main className="events-main">
        <CardShowPage key={showId} v={v} showId={showId} />
      </main>
    );
  }
  return (
    <div className="events">
      <aside className="events-side">
        <div className="lbl">Events</div>
        {TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? "sp spOn" : "sp"} onClick={() => v.openEvents(key)}>
            {label}
          </button>
        ))}
      </aside>
      <main className="events-main">
        {tab === "whatnot" ? (
          <>
            <WhatnotStreamTab v={v} />
            <FinishedStreams v={v} />
          </>
        ) : (
          <EventList key={tab} v={v} onlyShows={tab === "shows"} />
        )}
      </main>
    </div>
  );
}
