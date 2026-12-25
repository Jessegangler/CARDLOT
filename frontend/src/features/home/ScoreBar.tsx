import type { Score } from "../operations/track/trackApi";
import "./home.css";
import { scoreWords } from "./homeTeam";

/** How someone keeps up with their due dates this month: green on time or early, amber late, red missed. */
export function ScoreBar({ score }: { score: Score }) {
  const parts = { good: score.early + score.on_time, late: score.late, missed: score.missed };
  return (
    <span className="score-bar" role="img" aria-label={`This month: ${scoreWords(score)}`} title={scoreWords(score)}>
      {Object.entries(parts).map(([kind, count]) =>
        count ? <span key={kind} className={`score-${kind}`} style={{ flexGrow: count }} /> : null,
      )}
    </span>
  );
}
