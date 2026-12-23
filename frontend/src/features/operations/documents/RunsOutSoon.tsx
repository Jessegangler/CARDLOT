// "Runs out soon" at the top of Operations (#234): the papers that expire within 60 days or already have. Nothing
// shows when there are none.

import { shortDate } from "../../bookkeeping/format";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadExpiring } from "./documentsApi";
import { badgeClass, expiresLabel, SOON_DAYS } from "./expiry";
import "./documents.css";

interface RunsOutSoonProps {
  /** Goes up with each change in Documents, to read the list again. */
  changes: number;
  open: (name: string) => void;
}

export function RunsOutSoon({ changes, open }: RunsOutSoonProps) {
  const { data, error } = useLoad(loadExpiring, String(changes));
  if (error) return <div role="alert">Could not check which papers run out soon. {error}</div>;
  const soon = (data ?? []).filter((paper) => paper.days_left !== null && paper.days_left <= SOON_DAYS);
  if (soon.length === 0) return null;
  return (
    <section className="card papers" aria-label="Runs out soon">
      <b>Runs out soon</b>
      {soon.map((paper) => (
        <div key={paper.id} className="papers-soon">
          <div className="papers-about">
            <span>{paper.name}</span>
            <small>
              {paper.folder} · {shortDate(paper.expires_on)}
            </small>
          </div>
          <span className={badgeClass(paper.days_left!)}>{expiresLabel(paper.days_left!)}</span>
          <button className="btn2" aria-label={`Open ${paper.name}`} onClick={() => open(paper.name)}>
            Open
          </button>
        </div>
      ))}
    </section>
  );
}
