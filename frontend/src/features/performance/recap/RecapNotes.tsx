// Home: on every partner's sticky note board, a note for each month, quarter or year that just ended. Green when its
// goals were reached and red when not. Clicking one opens Performance, Goals and plays its recap, and the note has then
// done its job: it leaves the board of the person who clicked it.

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
  /** Whether the board belongs to whoever is looking. A look at someone else's note leaves it there for them. */
  mine: boolean;
  open: (period: Period) => void;
}

export function RecapNotes({ recaps, person, mine, open }: RecapNotesProps) {
  const notes = recaps.notesFor(person);
  if (!notes.length) return null;
  const watch = (period: Period) => {
    if (mine) recaps.putAway(person, period);
    open(period);
  };
  return (
    <div className="recap-notes">
      {notes.map(({ period, color }) => (
        <div key={period.key} className={`recap-note recap-note-${color}`}>
          <button className="recap-note-open" title={COLOR_HINTS[color]} onClick={() => watch(period)}>
            <span>🎉 {GOALS_LABELS[period.length]}</span>
            <b>{periodName(period)} is a wrap!</b>
          </button>
          {mine ? (
            <button
              className="recap-note-away"
              aria-label={`Put away the ${periodName(period)} note`}
              title="Put away. The recap stays on Performance, Goals."
              onClick={() => recaps.putAway(person, period)}
            >
              ×
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
