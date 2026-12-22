// "Who's keeping up": beside the to-do lists, how each partner is doing on their due dates this month. A mock-up for
// now, with made-up counts.
// BACKEND (keeping up): GET /api/tasks/scoreboard?month=2026-12 -> [{owner, early, on_time, late, missed, streak}],
// counted from tasks with a due date: done before the due day = early, on it = on time, after it = late, still open
// past it = missed.

import "./home.css";

interface Score {
  name: string;
  color: string;
  early: number;
  onTime: number;
  late: number;
  missed: number;
  /** Tasks in a row done by their due date. */
  streak: number;
}

const SCORES: Score[] = [
  { name: "Jesse", color: "#d7263d", early: 6, onTime: 4, late: 1, missed: 1, streak: 3 },
  { name: "Lucas", color: "#1f4fd1", early: 4, onTime: 6, late: 0, missed: 0, streak: 10 },
  { name: "Jaren", color: "#1f9d55", early: 3, onTime: 5, late: 2, missed: 0, streak: 4 },
];

/** Share of tasks done by the due date, 0–100. */
function onTrack(score: Score): number {
  const total = score.early + score.onTime + score.late + score.missed;
  return total ? Math.round((100 * (score.early + score.onTime)) / total) : 0;
}

export function KeepingUp() {
  const ranked = [...SCORES].sort((a, b) => onTrack(b) - onTrack(a) || b.streak - a.streak);
  return (
    <section className="card keeping-up">
      <div className="keeping-up-head">
        <span className="keeping-up-title">Who's keeping up</span>
        <span className="lbl">December</span>
      </div>
      {ranked.map((score, place) => (
        <div key={score.name} className="keeping-up-row">
          <span className={place === 0 ? "keeping-up-place first" : "keeping-up-place"}>{place + 1}</span>
          <div className="keeping-up-main">
            <div className="keeping-up-name">
              <b style={{ color: score.color }}>{score.name}</b>
              <span>{onTrack(score)}% on time</span>
            </div>
            <div className="keeping-up-bar" aria-hidden="true">
              <span className="ku-early" style={{ flex: score.early }} />
              <span className="ku-on-time" style={{ flex: score.onTime }} />
              <span className="ku-late" style={{ flex: score.late }} />
              <span className="ku-missed" style={{ flex: score.missed }} />
            </div>
            <div className="keeping-up-counts">
              {score.early} early · {score.onTime} on time · {score.late} late · {score.missed} missed
              {score.streak >= 5 ? <span className="keeping-up-streak">🔥 {score.streak} in a row</span> : null}
            </div>
          </div>
        </div>
      ))}
      <div className="keeping-up-key" aria-hidden="true">
        <span>
          <i className="ku-early" /> Early
        </span>
        <span>
          <i className="ku-on-time" /> On time
        </span>
        <span>
          <i className="ku-late" /> Late
        </span>
        <span>
          <i className="ku-missed" /> Missed
        </span>
      </div>
      <div className="keeping-up-note">Mock-up with made-up counts.</div>
    </section>
  );
}
