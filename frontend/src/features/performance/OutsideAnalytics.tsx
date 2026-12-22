// Figures that live on eBay, Whatnot and YouTube (GET /api/performance/outside-analytics/<source>). A box whose
// service is not connected yet says what it requires.

import { useLoad } from "../bookkeeping/useLoad";
import { MissingNote, type OpenBooks } from "./MissingNote";
import type { Missing } from "./missingData";
import { OUTSIDE_SOURCES, outsideHint, outsideValue, type OutsideSource } from "./outsideAnalyticsLogic";
import { loadOutsideFigures } from "./performanceApi";

export function OutsideAnalytics({ openBooks }: { openBooks: OpenBooks }) {
  return (
    <section className="card perf-outside">
      <div className="lbl">Outside analytics</div>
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
  const loaded = useLoad(() => loadOutsideFigures(source.key));
  const { data } = loaded;
  const problem = loaded.error || data?.error;
  let missing: Missing | null = null;
  if (problem) missing = { short: `Could not load from ${source.name}`, how: problem };
  else if (data?.state === "not_connected") missing = { short: `Requires ${source.name} hookup`, how: source.how };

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
