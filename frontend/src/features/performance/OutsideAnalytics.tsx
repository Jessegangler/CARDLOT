// Figures that live on eBay, Whatnot and YouTube (GET /api/performance/outside-analytics/<source>). A service that
// is not connected yet gets the same note as everywhere else, saying where to connect it (issue 199).
// eBay's figures have a box of their own, "From eBay", away from the others: eBay's agreement forbids showing how
// eBay does next to another service (#275). No total, order or chart mixes them.

import { usesChannel } from "../../lib/features";
import { BrokenNote } from "../../lib/ConnectionNote";
import { NotConnected } from "../../lib/NotConnected";
import { MissingNote, type OpenBooks } from "./MissingNote";
import type { Missing } from "./missingData";
import { OUTSIDE_SOURCES, outsideHint, outsideValue, readAtText, type OutsideSource } from "./outsideAnalyticsLogic";
import { useOutsideFigures } from "./useOutsideFigures";

const EBAY = OUTSIDE_SOURCES.filter((source) => source.key === "ebay");
const OTHERS = OUTSIDE_SOURCES.filter((source) => source.key !== "ebay");

export function OutsideAnalytics({ openBooks }: { openBooks: OpenBooks }) {
  const others = OTHERS.filter((source) => usesChannel(source.key));
  return (
    <>
      {usesChannel("ebay") ? (
        <section className="card perf-outside" aria-label="From eBay">
          <div className="lbl">From eBay</div>
          <div className="perf-note">eBay's figures are read about every 6 hours, to stay within eBay's limits.</div>
          <div className="perf-outside-tiles">
            {EBAY.map((source) => (
              <SourceBoxes key={source.key} source={source} openBooks={openBooks} />
            ))}
          </div>
        </section>
      ) : null}
      {others.length ? (
        <section className="card perf-outside" aria-label="Outside analytics">
          <div className="lbl">Outside analytics</div>
          <div className="perf-note">Updates by itself, about every 15 minutes.</div>
          <div className="perf-outside-tiles">
            {others.map((source) => (
              <SourceBoxes key={source.key} source={source} openBooks={openBooks} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

/** One service's boxes. Each service loads by itself, so a slow one does not hold up the others. */
function SourceBoxes({ source, openBooks }: { source: OutsideSource; openBooks: OpenBooks }) {
  const { data, error } = useOutsideFigures(source.key);
  if (data?.error) {
    return (
      <div className="perf-outside-wide">
        <div className="lbl">{source.name}</div>
        <BrokenNote to={source.key} problem={data.error} />
      </div>
    );
  }
  const missing: Missing | null = error ? { short: `Could not load from ${source.name}`, how: error } : null;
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
          <div className="perf-tile-hint">
            {[outsideHint(figure, data), source.key === "ebay" ? readAtText(data) : ""].filter(Boolean).join(" · ")}
          </div>
        </>
      ) : null}
    </div>
  ));
}
