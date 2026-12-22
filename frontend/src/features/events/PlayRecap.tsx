// Plays the recap of a finished card show, in the same player as the month recaps.

import { useCallback, useState } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { RecapStory } from "../performance/recap/RecapStory";
import { loadResults } from "./eventsApi";
import { buildShowRecap } from "./showSlides";

async function loadSlides(showId: number) {
  const made = await loadResults(showId);
  const before = made.previous_show_id === null ? null : await loadResults(made.previous_show_id);
  return { title: made.name, slides: buildShowRecap(made, before) };
}

const nothing = () => undefined;

/** The button, and the recap once it was clicked. The figures are asked for again each time it plays. */
export function PlayRecap({ showId }: { showId: number }) {
  const [playing, setPlaying] = useState(false);
  const stop = useCallback(() => setPlaying(false), []);
  return (
    <>
      <button className="btn" onClick={() => setPlaying(true)}>
        🎉 Play the recap
      </button>
      {playing ? <ShowRecap showId={showId} close={stop} /> : null}
    </>
  );
}

function ShowRecap({ showId, close }: { showId: number; close: () => void }) {
  const recap = useLoad(() => loadSlides(showId), String(showId));
  if (recap.data) return <RecapStory {...recap.data} close={close} watched={nothing} />;
  return recap.error ? (
    <div role="alert" className="purchase-error">
      {recap.error}
    </div>
  ) : null;
}
