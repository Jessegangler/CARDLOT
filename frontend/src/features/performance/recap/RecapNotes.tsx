// Home: on every partner's sticky note board, a note for each month, quarter or year that just ended. Green when its
// goals were reached and red when not. Clicking one opens Performance, Goals and plays its recap. The note stays until that
// recap was watched to the end (RecapShelf.tsx).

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
  if (!notes.length) return null;
  return (
    <div className="recap-notes">
      {notes.map(({ period, color }) => (
        <div key={period.key} className={`recap-note recap-note-${color}`}>
          <button
            className="recap-note-open"
            title={canOpen ? COLOR_HINTS[color] : `Only ${person} can open this.`}
            disabled={!canOpen}
            onClick={() => open(period)}
          >
            <span>🎉 {GOALS_LABELS[period.length]}</span>
            <b>{periodName(period)} is a wrap!</b>
          </button>
        </div>
      ))}
    </div>
  );
}
