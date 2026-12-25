import { useCallback, useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadWrappedShows, type WrappedShow } from "../../events/eventsApi";
import { addDays, BEGINNING, todayLocal } from "../dateRange";
import { loadSales } from "../performanceApi";
import { loadGoalsWithPast } from "../periodGoals";
import { PERIOD_LENGTHS, type Period } from "../periods";
import { goalsAt } from "../goalLogic";
import { noteColor, recapsForNotes, type NoteColor } from "./recapLogic";
import { readWatched, showKey } from "./watched";

/** How long the note of a card show stays up for someone who doesn't watch it. A month's note stays about as long. */
const SHOW_NOTE_DAYS = 31;

export interface RecapNotesState {
  error: string;
  notesFor: (person: string) => { period: Period; color: NoteColor }[];
  showsFor: (person: string) => WrappedShow[];
  /** After a recap was played on Home: looks again at who has watched what. */
  reread: () => void;
}

/** The recaps that ended lately, for the sticky note boards on Home. Loaded once for all three boards. */
export function useRecapNotes(): RecapNotesState {
  const today = todayLocal();
  const loaded = useLoad(async () => (can("see_cost") ? loadSalesAndGoals(today) : null), today);
  const shows = useLoad(async () => (can("see_cost") ? loadWrappedShows() : null), today);
  const [watched, setWatched] = useState(readWatched);

  const notesFor = (person: string) => {
    if (!loaded.data?.sales.length) return [];
    const { sales, past } = loaded.data;
    // A business with nothing sold by then has nothing to look back on.
    return recapsForNotes(today, watched[person] ?? [])
      .filter((period) => period.to >= sales[0].sold_date)
      .map((period) => ({ period, color: noteColor(period, sales, goalsAt(past[period.length], period)) }));
  };
  const reread = useCallback(() => setWatched(readWatched()), []);
  const showsFor = (person: string) =>
    (shows.data ?? []).filter(
      (show) => show.date >= addDays(today, -SHOW_NOTE_DAYS) && !watched[person]?.includes(showKey(show.id)),
    );
  return {
    error: loaded.error || shows.error,
    notesFor,
    showsFor,
    reread,
  };
}

async function loadSalesAndGoals(today: string) {
  const [sales, month, quarter, year] = await Promise.all([
    loadSales(BEGINNING, today),
    ...PERIOD_LENGTHS.map(({ length }) => loadGoalsWithPast(length)),
  ]);
  return { sales, past: { month: month.past, quarter: quarter.past, year: year.past } };
}
