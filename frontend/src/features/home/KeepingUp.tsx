// "Who's keeping up": beside the to-do lists, how each partner is doing on their due dates this month.
// BACKEND (keeping up): GET /api/tasks/scoreboard?month=2026-12 -> [{owner, early, on_time, late, missed, streak}],
// counted from tasks with a due date: done before the due day = early, on it = on time, after it = late, still open
// past it = missed. Needs to-dos saved with an owner and a due date first.

import { NotConnected } from "../../lib/NotConnected";
import "./home.css";

export function KeepingUp() {
  return (
    <section className="card keeping-up home-box">
      <div className="home-box-head">
        <span>Who's keeping up</span>
      </div>
      <NotConnected
        what="How often each partner finishes on time will show here."
        connection="our own database, once it keeps each to-do's owner and due date"
      />
    </section>
  );
}
