// Home: on every partner's sticky note board, a note for each month, quarter or year that just ended. Green when its
// goals were reached and red when not. Clicking one opens Performance, Goals and plays its recap. A card show that is in the
// books gets a note too, and its recap plays right here. A note stays until that recap was watched to the end
// (RecapShelf.tsx, events/PlayRecap.tsx).

import { useCallback, useState } from "react";
import { nameOf } from "../../../lib/team";
import { ShowRecap } from "../../events/PlayRecap";
import type { Period } from "../periods";
import type { PeriodLength } from "../purchases/purchasesLogic";
import { periodName, type NoteColor } from "./recapLogic";
import type { RecapNotesState } from "./useRecapNotes";
import "./recap.css";

const GOALS_LABELS: Record<PeriodLength, string> = {
  month: "Monthly goals",
  quarter: "Quarterly goals",
  year: "Yearly goals",
};

/** What the color means, for screen readers and as a hint on hover. */
const COLOR_HINTS: Record<NoteColor, string> = {
  green: "Goals reached. Click for the recap.",
  red: "Goals not reached this time. Click for the recap.",
  yellow: "No goals were set. Click for the recap.",
};

interface RecapNotesProps {
  recaps: RecapNotesState;
  /** Whose board this is. */
  person: string;
  /** Only the owner opens a recap note. The other partners see it, but can't click it. */
  canOpen: boolean;
  open: (period: Period) => void;
}

export function RecapNotes({ recaps, person, canOpen, open }: RecapNotesProps) {
  const notes = recaps.notesFor(person);
  const shows = recaps.showsFor(person);
  const [playing, setPlaying] = useState<number | null>(null);
  const { reread } = recaps;
  const stop = useCallback(() => {
    setPlaying(null);
    reread();
  }, [reread]);
  if (!notes.length && !shows.length) return null;
  return (
    <div className="recap-notes">
      {notes.map(({ period, color }) => (
        <div key={period.key} className={`recap-note recap-note-${color}`}>
          <button
            className="recap-note-open"
            title={canOpen ? COLOR_HINTS[color] : `Only ${nameOf(person)} can open this.`}
            disabled={!canOpen}
            onClick={() => open(period)}
          >
            <span>🎉 {GOALS_LABELS[period.length]}</span>
            <b>{periodName(period)} is a wrap!</b>
          </button>
        </div>
      ))}
      {shows.map((show) => (
        <div key={`show-${show.id}`} className="recap-note recap-note-yellow">
          <button
            className="recap-note-open"
            title={canOpen ? "Click for the recap." : `Only ${nameOf(person)} can open this.`}
            disabled={!canOpen}
            onClick={() => setPlaying(show.id)}
          >
            <span>🎉 Card show</span>
            <b>{show.name} is a wrap!</b>
          </button>
        </div>
      ))}
      {playing ? <ShowRecap showId={playing} viewer={person} close={stop} /> : null}
    </div>
  );
}
