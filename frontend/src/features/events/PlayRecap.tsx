// Plays the recap of a finished card show, in the same player as the month recaps: from the show's own page, its sticky
// note on Home, its line in History and the shelf on Goals. Watching it to the end takes the note off your own board.

import { useCallback, useState } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { dayLabel } from "../performance/dateRange";
import { RecapStory } from "../performance/recap/RecapStory";
import { markWatched, showKey } from "../performance/recap/watched";
import { loadResults, loadWrappedShows } from "./eventsApi";
import { buildShowRecap } from "./showSlides";

async function loadSlides(showId: number) {
  const made = await loadResults(showId);
  const before = made.previous_show_id === null ? null : await loadResults(made.previous_show_id);
  return { title: made.name, slides: buildShowRecap(made, before) };
}

interface PlayRecapProps {
  showId: number;
  /** Who is watching. */
  viewer: string;
}

/** The button, and the recap once it was clicked. */
export function PlayRecap({ showId, viewer }: PlayRecapProps) {
  const [playing, setPlaying] = useState(false);
  const stop = useCallback(() => setPlaying(false), []);
  return (
    <>
      <button className="btn" onClick={() => setPlaying(true)}>
        🎉 Play the recap
      </button>
      {playing ? <ShowRecap showId={showId} viewer={viewer} close={stop} /> : null}
    </>
  );
}

/** The figures are asked for again each time it plays. */
export function ShowRecap({ showId, viewer, close }: PlayRecapProps & { close: () => void }) {
  const watched = useCallback(() => markWatched(viewer, showKey(showId)), [viewer, showId]);
  const recap = useLoad(() => loadSlides(showId), String(showId));
  if (recap.data) return <RecapStory {...recap.data} close={close} watched={watched} />;
  return recap.error ? (
    <div role="alert" className="purchase-error">
      {recap.error}
    </div>
  ) : null;
}

/** On Goals: the recaps of every card show, the latest first. */
export function ShowRecapShelf({ viewer }: { viewer: string }) {
  const shows = useLoad(loadWrappedShows);
  const [playing, setPlaying] = useState<number | null>(null);
  const stop = useCallback(() => setPlaying(null), []);
  if (shows.error) {
    return (
      <div role="alert" className="purchase-error">
        {shows.error}
      </div>
    );
  }
  if (!shows.data?.length) return null;
  return (
    <>
      <div className="lbl recap-shelf-shows">Card shows</div>
      <div className="recap-shelf">
        {shows.data.map((show) => (
          <button key={show.id} className="btn2" title={dayLabel(show.date, true)} onClick={() => setPlaying(show.id)}>
            🎉 {show.name}
          </button>
        ))}
      </div>
      {playing ? <ShowRecap showId={playing} viewer={viewer} close={stop} /> : null}
    </>
  );
}
