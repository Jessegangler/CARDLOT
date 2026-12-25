// Events (#273): every card show and Whatnot stream, and the page of one card show.

import type { ViewProps } from "../../app/types";
import { inMenu } from "../../lib/access";
import { PageMenu } from "../../lib/PageMenu";
import { WhatnotStreamTab } from "../inventory/whatnot/WhatnotStreamTab";
import { CardShowPage } from "./CardShowPage";
import { EventList, FinishedStreams } from "./EventList";
import { FinishedStream } from "./FinishedStream";
import "../inventory/inventory.css";
import "./events.css";

const TABS = [
  { key: "all", label: "All events" },
  { key: "shows", label: "Card shows" },
  { key: "whatnot", label: "Whatnot streams" },
];

export function EventsView({ v }: ViewProps) {
  const { tab, showId } = v.eventsPage;
  if (showId && tab === "whatnot") {
    return (
      <main className="page-main events-main">
        <FinishedStream key={showId} v={v} showId={showId} />
      </main>
    );
  }
  // A card show takes the whole width: at a booth the screen is a tablet.
  if (showId) {
    return (
      <main className="page-main events-main">
        <CardShowPage key={showId} v={v} showId={showId} />
      </main>
    );
  }
  return (
    <div className="events">
      <PageMenu title="Events" pages={TABS.filter(({ key }) => inMenu("events", key))} open={tab} goTo={v.openEvents} />
      <main className="page-main events-main">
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
