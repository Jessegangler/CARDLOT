/** The controls above a report: quick dates, the dates themselves, comparison, ready layouts and Export. */

import type { CompareBy, FileFormat } from "../../api";
import {
  NO_COMPARISON,
  QUICK_RANGES,
  quickRange,
  quickRangeName,
  type Comparison,
  type DateRange,
  type ReadyLayout,
} from "./reportDates";

const MAX_COMPARED = 12;
const FORMATS: { format: FileFormat; label: string }[] = [
  { format: "pdf", label: "PDF" },
  { format: "xlsx", label: "Excel" },
  { format: "csv", label: "CSV" },
];

/** `oneDay` is for reports as of a day: only the end date shows. */
export function DatePicker({
  range,
  oneDay = false,
  onChange,
}: {
  range: DateRange;
  oneDay?: boolean;
  onChange: (range: DateRange) => void;
}) {
  const today = new Date();
  return (
    <>
      <label className="rptControl">
        Quick dates
        <select
          className="in"
          value={quickRangeName(range, today)}
          onChange={(e) => e.target.value && onChange(quickRange(e.target.value, today))}
        >
          <option value="">Custom</option>
          {QUICK_RANGES.map((item) => (
            <option key={item.label}>{item.label}</option>
          ))}
        </select>
      </label>
      {oneDay ? null : (
        <label className="rptControl">
          From
          <input
            className="in"
            type="date"
            value={range.from}
            onChange={(e) => onChange({ ...range, from: e.target.value })}
          />
        </label>
      )}
      <label className="rptControl">
        {oneDay ? "As of" : "To"}
        <input
          className="in"
          type="date"
          value={range.to}
          onChange={(e) => onChange({ ...range, to: e.target.value })}
        />
      </label>
    </>
  );
}

export function ComparisonPicker({
  comparison,
  onChange,
}: {
  comparison: Comparison;
  onChange: (comparison: Comparison) => void;
}) {
  return (
    <>
      <label className="rptControl">
        Compare with
        <select
          className="in"
          value={comparison.periods}
          onChange={(e) => onChange({ ...comparison, periods: Number(e.target.value) })}
        >
          <option value={0}>None</option>
          {Array.from({ length: MAX_COMPARED }, (_, index) => index + 1).map((periods) => (
            <option key={periods} value={periods}>
              {periods} earlier
            </option>
          ))}
        </select>
      </label>
      {comparison.periods > 0 ? (
        <label className="rptControl">
          By
          <select
            className="in"
            value={comparison.by}
            onChange={(e) => onChange({ ...comparison, by: e.target.value as CompareBy })}
          >
            <option value="month">Month</option>
            <option value="quarter">Quarter</option>
            <option value="year">Year</option>
          </select>
        </label>
      ) : null}
    </>
  );
}

export function LayoutButtons({
  layouts,
  onPick,
}: {
  layouts: ReadyLayout[];
  onPick: (range: DateRange, comparison: Comparison) => void;
}) {
  const today = new Date();
  return (
    <div className="bkRow rptLayouts">
      <span className="bkMuted">Common formats:</span>
      {layouts.map((layout) => (
        <button
          key={layout.label}
          className="acctLink"
          onClick={() => {
            const comparison = layout.comparison(today);
            onPick(quickRange(layout.range, today), comparison.periods ? comparison : NO_COMPARISON);
          }}
        >
          {layout.label}
        </button>
      ))}
    </div>
  );
}

export function ExportButtons({ busy, onExport }: { busy: boolean; onExport: (format: FileFormat) => void }) {
  return (
    <div className="bkRow">
      <span className="bkMuted">Export:</span>
      {FORMATS.map((item) => (
        <button key={item.format} className="btn2" disabled={busy} onClick={() => onExport(item.format)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}
