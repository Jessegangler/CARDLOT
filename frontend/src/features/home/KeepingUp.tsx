// "Who's keeping up": beside the to-do lists, how each partner is doing on their due dates this month, from the saved
// to-dos (GET /api/tasks/scoreboard, #149): done before the due day = early, on it = on time, after it = late, still
// open past it = missed. "What feeds this?" opens Operations › What we track (#202, part 4).

import { useState } from "react";
import { nameOf } from "../../lib/team";
import { useLoad } from "../bookkeeping/useLoad";
import type { AppLink } from "../operations/history/historyLinks";
import { loadScoreboard } from "../operations/track/trackApi";
import { todayLocal } from "../performance/dateRange";
import "./home.css";

const WHAT_WE_TRACK: AppLink = { screen: "ops", ops: "track" };

export function KeepingUp({ goTo }: { goTo: (link: AppLink) => void }) {
  const [month] = useState(() => todayLocal().slice(0, 7));
  const board = useLoad(() => loadScoreboard(month), month);
  return (
    <section className="card keeping-up home-box" aria-label="Who's keeping up">
      <div className="home-box-head">
        <span>Who's keeping up</span>
        <button className="btn2" style={{ fontSize: "11px" }} onClick={() => goTo(WHAT_WE_TRACK)}>
          What feeds this?
        </button>
      </div>
      {board.error ? <div className="lbl">{board.error}</div> : null}
      {board.data && board.data.length === 0 ? <div className="lbl">No to-do is due this month yet.</div> : null}
      {board.data?.map((score) => (
        <div key={score.owner} style={{ fontSize: "13px" }}>
          <b>{nameOf(score.owner)}</b> {score.early + score.on_time} on time or early · {score.late} late ·{" "}
          {score.missed} missed
        </div>
      ))}
    </section>
  );
}
