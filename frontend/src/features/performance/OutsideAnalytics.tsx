// Figures that live on eBay, Whatnot and YouTube (GET /api/performance/outside-analytics/<source>). A service that
// is not connected yet gets the same note as everywhere else, saying where to connect it (issue 199).

import { NotConnected } from "../../lib/NotConnected";
import { MissingNote, type OpenBooks } from "./MissingNote";
import type { Missing } from "./missingData";
import { OUTSIDE_SOURCES, outsideHint, outsideValue, type OutsideSource } from "./outsideAnalyticsLogic";
import { useOutsideFigures } from "./useOutsideFigures";

export function OutsideAnalytics({ openBooks }: { openBooks: OpenBooks }) {
  return (
    <section className="card perf-outside">
      <div className="lbl">Outside analytics</div>
      <div className="perf-note">Updates by itself, about every 15 minutes.</div>
      <div className="perf-outside-tiles">
        {OUTSIDE_SOURCES.map((source) => (
          <SourceBoxes key={source.key} source={source} openBooks={openBooks} />
        ))}
      </div>
    </section>
  );
}

/** One service's boxes. Each service loads by itself, so a slow one does not hold up the others. */
function SourceBoxes({ source, openBooks }: { source: OutsideSource; openBooks: OpenBooks }) {
  const { data, error } = useOutsideFigures(source.key);
  const problem = error || data?.error;
  const missing: Missing | null = problem ? { short: `Could not load from ${source.name}`, how: problem } : null;
  if (!missing && data?.state === "not_connected") {
    return (
      <div className="perf-outside-wide">
        <div className="lbl">{source.name}</div>
        <NotConnected kind="connect" what={`Figures from ${source.name} will show here.`} needs={[source.key]} />
      </div>
    );
  }

  return source.figures.map((figure) => (
    <div key={figure.key}>
      <div className="lbl">
        {source.name} · {figure.label}
      </div>
      {missing ? <MissingNote missing={missing} openBooks={openBooks} /> : null}
      {!missing && !data ? <div className="perf-note">Loading…</div> : null}
      {!missing && data ? (
        <>
          <div className="perf-tile-value">{outsideValue(figure, data)}</div>
          <div className="perf-tile-hint">{outsideHint(figure, data)}</div>
        </>
      ) : null}
    </div>
  ));
}
