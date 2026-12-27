// The reminder on Home and in Events: a card show nobody wrapped up isn't in the books, so its sales and its sales tax
// are missing there. A show that is on today doesn't need one, and only who can do the next step hears of it.

import type { ViewProps } from "../../app/types";
import "./events.css";
import { can } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { dayLabel, todayLocal } from "../performance/dateRange";
import { loadShowsToWrapUp } from "./eventsApi";

export function ShowsToWrapUp({ v }: ViewProps) {
  const shows = useLoad(loadShowsToWrapUp);
  const today = todayLocal();
  return shows.data
    ?.filter((show) => (show.finished ? can("see_books") : can("sell") && show.show_date < today))
    .map((show) => (
      <div key={show.show_id} role="status" className="events-wrap-up">
        <span>
          <b>{show.name}</b> ({dayLabel(show.show_date, true)}){" "}
          {show.finished ? "is finished, but not in the books yet." : "isn't finished yet, so it isn't in the books."}
        </span>
        <button className="btn" onClick={() => v.openEvents("shows", show.show_id)}>
          {show.finished ? "Check the bookkeeping" : "Finish it"}
        </button>
      </div>
    ));
}
