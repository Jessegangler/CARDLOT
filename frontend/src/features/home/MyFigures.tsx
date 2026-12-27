// The figures someone picked for the top of their Home (#439), under Current listings and Total sales.

import { whoIsSeen } from "../../lib/whoIsIn";
import { useLoad } from "../bookkeeping/useLoad";
import { useCardSaved } from "../inventory/cards/cardLink";
import type { DateRange } from "../performance/dateRange";
import { Figure, Problem } from "../performance/page";
import "../performance/performance.css";
import { FIGURES, loadFigures, type FigureId } from "./homeFigures";

interface MyFiguresProps {
  /** At least one. */
  ids: FigureId[];
  range: DateRange;
  today: string;
}

export function MyFigures({ ids, range, today }: MyFiguresProps) {
  const loaded = useLoad(() => loadFigures(ids, range, today), `${ids.join()} ${range.from} ${range.to} ${today}`);
  useCardSaved(loaded.reload);
  const hintOf = (id: FigureId) => {
    const { source, hint } = FIGURES[id];
    return source === "cash" && whoIsSeen() ? "only on their own login" : (hint ?? range.label);
  };
  return (
    <section aria-label="My figures">
      <Problem error={loaded.error} />
      <div className="perf-figure-row">
        {ids.map((id) => {
          // While other dates load, the old number would stand under the new dates.
          const value = !loaded.data ? "…" : loaded.loading && !FIGURES[id].hint ? "…" : FIGURES[id].words(loaded.data);
          return <Figure key={id} label={FIGURES[id].name} value={value ?? "—"} hint={hintOf(id)} />;
        })}
      </div>
    </section>
  );
}
