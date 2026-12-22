// Home: a sticky note for each month, quarter or year that just ended, green when its goals were reached and red when
// not. Clicking one opens its recap.

import { useCallback, useState } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { BEGINNING, todayLocal } from "../dateRange";
import { Problem } from "../page";
import { loadSales } from "../performanceApi";
import { loadPeriodGoals } from "../periodGoals";
import { PERIOD_LENGTHS, type Period } from "../periods";
import { noteColor, periodName, recapsForNotes, type NoteColor } from "./recapLogic";
import { RecapStory } from "./RecapStory";
import "./recap.css";

const PUT_AWAY_KEY = "cardlot.recaps.put-away";

/** Said in words too, for anyone who can't tell the colors apart. */
const NOTE_TEXTS: Record<NoteColor, string> = {
  green: "We hit our goals! Click to see it",
  red: "Goals not hit this time. Click for the good parts",
  yellow: "Click to see how we did",
};

async function loadSalesAndGoals(today: string) {
  const [sales, month, quarter, year] = await Promise.all([
    loadSales(BEGINNING, today),
    ...PERIOD_LENGTHS.map(({ length }) => loadPeriodGoals(length)),
  ]);
  return { sales, goals: { month, quarter, year } };
}

export function RecapNotes() {
  const today = todayLocal();
  const [putAway, setPutAway] = useState(readPutAway);
  const [open, setOpen] = useState<Period | null>(null);
  const loaded = useLoad(() => loadSalesAndGoals(today), today);
  const close = useCallback(() => setOpen(null), []);
  if (!loaded.data) return <Problem error={loaded.error} />;

  const { sales, goals } = loaded.data;
  // A business with nothing sold by then has nothing to look back on.
  const periods = recapsForNotes(today, putAway).filter((period) => sales.length && period.to >= sales[0].sold_date);
  const putAwayNote = (period: Period) => {
    const keys = [...putAway, period.key];
    setPutAway(keys);
    localStorage.setItem(PUT_AWAY_KEY, JSON.stringify(keys));
  };

  if (!periods.length) return null;
  return (
    <>
      <div className="recap-notes">
        {periods.map((period) => {
          const color = noteColor(period, sales, goals[period.length]);
          return (
            <div key={period.key} className={`recap-note recap-note-${color}`}>
              <button className="recap-note-open" onClick={() => setOpen(period)}>
                <span aria-hidden="true">🎉</span>
                <b>{periodName(period)} is a wrap!</b>
                <span>{NOTE_TEXTS[color]}</span>
              </button>
              <button
                className="recap-note-away"
                aria-label={`Put away the ${periodName(period)} note`}
                title="Put away. The recap stays on Performance, Goals."
                onClick={() => putAwayNote(period)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      {open ? <RecapStory period={open} sales={sales} goals={goals[open.length]} close={close} /> : null}
    </>
  );
}

function readPutAway(): string[] {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(PUT_AWAY_KEY) ?? "[]");
    return Array.isArray(keys) ? keys : [];
  } catch {
    // Unreadable or blocked storage: show the notes again.
    return [];
  }
}
