// What every Performance page is given, and the small pieces they share.

import { ErrorText } from "../../lib/ErrorText";
import type { OpenBooks } from "./MissingNote";
import type { DateRange } from "./dateRange";
import type { DataCheck, Sale } from "./performanceApi";
import type { Period } from "./periods";

export interface PageProps {
  /** Sales in the chosen dates and in the period before them. */
  sales: Sale[];
  check: DataCheck;
  range: DateRange;
  before: DateRange | null;
  openBooks: OpenBooks;
  openInventory: (tab: string) => void;
  /** Opens another Performance page by its key. */
  openPage: (key: string) => void;
  /** Loads the sales again after a change. */
  reload: () => void;
  /** The recap to play when the page opens, from a sticky note on Home. Only Goals uses it. */
  recap: Period | null;
  /** Who is watching the recaps: their own sticky note comes down after one. */
  viewer: string;
}

export function Problem({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="purchase-error">
      <ErrorText text={error} />
    </div>
  ) : null;
}

/** A plain figure in the style of the overview's boxes. */
export function Figure({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="perf-tile still">
      <span className="perf-tile-label">{label}</span>
      <span className="perf-tile-value">{value}</span>
      <span className="perf-tile-hint">{hint}</span>
    </div>
  );
}
