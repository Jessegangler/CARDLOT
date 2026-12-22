import { useState } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { BEGINNING, todayLocal } from "../dateRange";
import { loadSales } from "../performanceApi";
import { loadPeriodGoals } from "../periodGoals";
import { PERIOD_LENGTHS, type Period } from "../periods";
import { noteColor, recapsForNotes, type NoteColor } from "./recapLogic";
import { readWatched } from "./watched";

export interface RecapNotesState {
  error: string;
  notesFor: (person: string) => { period: Period; color: NoteColor }[];
}

/** The recaps that ended lately, for the sticky note boards on Home. Loaded once for all three boards. */
export function useRecapNotes(): RecapNotesState {
  const today = todayLocal();
  const loaded = useLoad(() => loadSalesAndGoals(today), today);
  const [watched] = useState(readWatched);

  const notesFor = (person: string) => {
    if (!loaded.data?.sales.length) return [];
    const { sales, goals } = loaded.data;
    // A business with nothing sold by then has nothing to look back on.
    return recapsForNotes(today, watched[person] ?? [])
      .filter((period) => period.to >= sales[0].sold_date)
      .map((period) => ({ period, color: noteColor(period, sales, goals[period.length]) }));
  };
  return { error: loaded.error, notesFor };
}

async function loadSalesAndGoals(today: string) {
  const [sales, month, quarter, year] = await Promise.all([
    loadSales(BEGINNING, today),
    ...PERIOD_LENGTHS.map(({ length }) => loadPeriodGoals(length)),
  ]);
  return { sales, goals: { month, quarter, year } };
}
