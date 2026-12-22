// What the others sold, bought and traded at a closed show waits for Jesse. Here he posts all of it at once.

import { shortDate } from "../../bookkeeping/format";
import type { WaitingShow } from "./showModeLogic";

interface WaitingShowsProps {
  shows: WaitingShow[];
  isApprover: boolean;
  busy: boolean;
  onPostAll: (showId: number) => void;
}

export function WaitingShows({ shows, isApprover, busy, onPostAll }: WaitingShowsProps) {
  return shows.map((show) => (
    <div key={show.show_id} className="show-mode-row show-mode-between show-waiting">
      <span>
        {show.name} ({shortDate(show.show_date)}): {show.entries} {show.entries === 1 ? "entry waits" : "entries wait"}{" "}
        {isApprover ? "for you to post." : "for Jesse to post."}
      </span>
      {isApprover ? (
        <button className="btn" disabled={busy} onClick={() => onPostAll(show.show_id)}>
          {show.entries === 1 ? "Post it" : `Post all ${show.entries}`}
        </button>
      ) : null}
    </div>
  ));
}
