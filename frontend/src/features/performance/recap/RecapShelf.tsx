// Goals: the recaps of every month, quarter or year that is over, back to the first sale, and of every card show. Watching one to the end takes
// its sticky note down from the board of whoever watched it.

import { uses } from "../../../lib/features";
import { useCallback, useState } from "react";
import { ShowRecapShelf } from "../../events/PlayRecap";
import { addDays, dayLabel } from "../dateRange";
import { goalsAt } from "../goalLogic";
import type { GoalTarget, Sale } from "../performanceApi";
import { finishedPeriods, periodOf, type Period } from "../periods";
import type { PeriodLength } from "../purchases/purchasesLogic";
import { buildRecap, periodName } from "./recapLogic";
import { RecapStory } from "./RecapStory";
import { markWatched } from "./watched";
import "./recap.css";

interface RecapShelfProps {
  length: PeriodLength;
  /** Every sale on record, oldest first. */
  sales: Sale[];
  past: GoalTarget[];
  today: string;
  /** The recap to play straight away, if any. */
  startWith: Period | null;
  /** Who is watching. */
  viewer: string;
}

export function RecapShelf({ length, sales, past, today, startWith, viewer }: RecapShelfProps) {
  const [open, setOpen] = useState(startWith);
  const close = useCallback(() => setOpen(null), []);
  const watched = useCallback(() => {
    if (open) markWatched(viewer, open.key);
  }, [open, viewer]);
  const periods = sales.length ? finishedPeriods(length, today, sales[0].sold_date) : [];
  const nextDay = dayLabel(addDays(periodOf(length, today).to, 1), true);
  return (
    <>
      <section className="card">
        <div className="lbl">Recaps</div>
        <div className="recap-shelf">
          {periods.map((period) => (
            <button key={period.key} className="btn2" onClick={() => setOpen(period)}>
              🎉 {periodName(period)}
            </button>
          ))}
        </div>
        <div className="perf-note">
          The next one is ready on {nextDay}
          {uses("todos") ? ", and leaves a sticky note on everyone's board on Home" : ""}.
        </div>
        <ShowRecapShelf viewer={viewer} />
      </section>
      {open ? (
        <RecapStory
          title={periodName(open)}
          slides={buildRecap(open, sales, goalsAt(past, open))}
          close={close}
          watched={watched}
        />
      ) : null}
    </>
  );
}
