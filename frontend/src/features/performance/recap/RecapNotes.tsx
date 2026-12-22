// Home: on every partner's sticky note board, a note for each month, quarter or year that just ended. Green when its
// goals were reached and red when not. Clicking one opens Performance, Goals and plays its recap.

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
  /** Whose board this is, and who is looking: like any note, only its owner puts it away. */
  person: string;
  me: string;
  open: (period: Period) => void;
}

export function RecapNotes({ recaps, person, me, open }: RecapNotesProps) {
  const notes = recaps.notesFor(person);
  if (!notes.length) return null;
  return (
    <div className="recap-notes">
      {notes.map(({ period, color }) => (
        <div key={period.key} className={`recap-note recap-note-${color}`}>
          <button className="recap-note-open" title={COLOR_HINTS[color]} onClick={() => open(period)}>
            <span>🎉 {GOALS_LABELS[period.length]}</span>
            <b>{periodName(period)} is a wrap!</b>
          </button>
          {person === me ? (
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
