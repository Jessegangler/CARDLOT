// The "Columns" button of the card table: turn columns on or off, and drag them into order. The arrows do the same
// from the keyboard and on a phone. The table's headings can be dragged too (CardTable.tsx).

import { asksKind } from "./kinds";
import { uses } from "../../../lib/features";
import { useState } from "react";
import { useClickAway } from "../../../lib/useClickAway";
import "./cardFilters.css";
import {
  columnsToPick,
  FIXED_COLUMN,
  standardColumns,
  columnsFor,
  moveColumn,
  toggleColumn,
  type ColumnKey,
} from "./columns";

interface ColumnMenuProps {
  shown: ColumnKey[];
  change: (columns: ColumnKey[]) => void;
}

export function ColumnMenu({ shown, change }: ColumnMenuProps) {
  const [open, setOpen] = useState(false);
  const [dragged, setDragged] = useState<ColumnKey | null>(null);
  const menu = useClickAway(open, () => setOpen(false));
  const hidden = columnsToPick().filter(
    (column) =>
      !shown.includes(column.key) &&
      (column.key !== "times_shown" || uses("whatnot")) &&
      ((column.key !== "kind" && column.key !== "language") || asksKind()),
  );
  return (
    <span className="inv-columns" ref={menu}>
      <button className="card-table-keys" aria-expanded={open} onClick={() => setOpen(!open)}>
        Columns
      </button>
      {open ? (
        <div className="inv-pop inv-columns-menu" role="group" aria-label="Columns">
          <div className="lbl">Drag or use the arrows to reorder</div>
          {columnsFor(shown).map((column, place) => (
            <div
              key={column.key}
              className={dragged === column.key ? "inv-columns-row dragged" : "inv-columns-row"}
              draggable
              onDragStart={() => setDragged(column.key)}
              onDragEnd={() => setDragged(null)}
              onDragOver={(event) => {
                event.preventDefault();
                if (dragged && dragged !== column.key) change(moveColumn(shown, dragged, column.key));
              }}
            >
              <label>
                <input
                  type="checkbox"
                  checked
                  disabled={column.key === FIXED_COLUMN}
                  onChange={() => change(toggleColumn(shown, column.key))}
                />
                {column.label}
              </label>
              <button
                aria-label={`Move ${column.label} up`}
                disabled={place === 0}
                onClick={() => change(moveColumn(shown, column.key, shown[place - 1]))}
              >
                ▲
              </button>
              <button
                aria-label={`Move ${column.label} down`}
                disabled={place === shown.length - 1}
                onClick={() => change(moveColumn(shown, column.key, shown[place + 1]))}
              >
                ▼
              </button>
            </div>
          ))}
          <div className="lbl">Add a column</div>
          <div className="inv-columns-more">
            {hidden.map((column) => (
              <label key={column.key}>
                <input type="checkbox" checked={false} onChange={() => change(toggleColumn(shown, column.key))} />
                {column.label}
              </label>
            ))}
          </div>
          <button className="btn2" onClick={() => change(standardColumns())}>
            Reset columns
          </button>
        </div>
      ) : null}
    </span>
  );
}
