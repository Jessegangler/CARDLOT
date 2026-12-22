// Picks the lot low-value cards came from.

import type { Lot } from "../../performance/performanceApi";

interface LotSelectProps {
  label: string;
  /** What leaving it empty means. */
  none: string;
  lots: Lot[];
  value: string;
  onPick: (lot: string) => void;
}

export function LotSelect({ label, none, lots, value, onPick }: LotSelectProps) {
  return (
    <label>
      <span className="lbl">{label}</span>
      <select className="in" value={value} onChange={(e) => onPick(e.target.value)}>
        <option value="">{none}</option>
        {lots.map(({ lot }) => (
          <option key={lot} value={lot}>
            {lot}
          </option>
        ))}
      </select>
    </label>
  );
}
