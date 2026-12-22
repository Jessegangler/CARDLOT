import { useState } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { BEGINNING, todayLocal } from "../dateRange";
import { loadSales } from "../performanceApi";
import { loadPeriodGoals } from "../periodGoals";
import { PERIOD_LENGTHS, type Period } from "../periods";
import { noteColor, recapsForNotes, type NoteColor } from "./recapLogic";

const PUT_AWAY_KEY = "cardlot.recaps.put-away";

/** The keys of the recaps each partner has put away. */
type PutAway = Record<string, string[]>;

export interface RecapNotesState {
  error: string;
  notesFor: (person: string) => { period: Period; color: NoteColor }[];
  putAway: (person: string, period: Period) => void;
}

/** The recaps that ended lately, for the sticky note boards on Home. Loaded once for all three boards. */
export function useRecapNotes(): RecapNotesState {
  const today = todayLocal();
  const loaded = useLoad(() => loadSalesAndGoals(today), today);
  const [away, setAway] = useState(readPutAway);

  const notesFor = (person: string) => {
    if (!loaded.data?.sales.length) return [];
    const { sales, goals } = loaded.data;
    // A business with nothing sold by then has nothing to look back on.
    return recapsForNotes(today, away[person] ?? [])
      .filter((period) => period.to >= sales[0].sold_date)
      .map((period) => ({ period, color: noteColor(period, sales, goals[period.length]) }));
  };
  const putAway = (person: string, period: Period) => {
    const changed = { ...away, [person]: [...(away[person] ?? []), period.key] };
    setAway(changed);
    localStorage.setItem(PUT_AWAY_KEY, JSON.stringify(changed));
  };
  return { error: loaded.error, notesFor, putAway };
}

async function loadSalesAndGoals(today: string) {
  const [sales, month, quarter, year] = await Promise.all([
    loadSales(BEGINNING, today),
    ...PERIOD_LENGTHS.map(({ length }) => loadPeriodGoals(length)),
  ]);
  return { sales, goals: { month, quarter, year } };
}

function readPutAway(): PutAway {
  try {
    return { ...JSON.parse(localStorage.getItem(PUT_AWAY_KEY) ?? "{}") };
  } catch {
    // Unreadable or blocked storage: show the notes again.
    return {};
  }
}
