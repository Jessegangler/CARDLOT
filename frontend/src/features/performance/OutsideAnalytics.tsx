// Figures that live on eBay, Whatnot and YouTube. None of them is connected yet, so each box says what it requires.
// BACKEND (outside analytics): later integrations: eBay Analytics API (impressions, CTR), Whatnot stream stats,
// YouTube Data API. Store daily snapshots in marketing_metrics.

import { MissingNote, type OpenBooks } from "./MissingNote";

const SOURCES = [
  {
    name: "eBay",
    figures: ["Impressions", "Click-through"],
    how: "Requires connecting your eBay seller account to the app. That connection is not built yet.",
  },
  {
    name: "Whatnot",
    figures: ["Avg viewers", "Followers"],
    how: "Requires your show figures from Whatnot. Bringing them into the app is not built yet.",
  },
  {
    name: "YouTube",
    figures: ["Views", "Subscribers"],
    how: "Requires connecting the YouTube channel to the app. That connection is not built yet.",
  },
];

export function OutsideAnalytics({ openBooks }: { openBooks: OpenBooks }) {
  return (
    <section className="card perf-outside">
      <div className="lbl">Outside analytics</div>
      <div className="perf-outside-tiles">
        {SOURCES.flatMap((source) =>
          source.figures.map((figure) => (
            <div key={source.name + figure}>
              <div className="lbl">
                {source.name} · {figure}
              </div>
              <MissingNote
                missing={{ short: `Requires ${source.name} hookup`, how: source.how }}
                openBooks={openBooks}
              />
            </div>
          )),
        )}
      </div>
    </section>
  );
}
