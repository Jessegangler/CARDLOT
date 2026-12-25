// Rows of the spreadsheet with a cell to put right: why, and a box for each value to type.

import { useEffect, useRef, useState } from "react";
import type { ProblemRow, Sheet, SheetColumn } from "./spreadsheetApi";
import { LEAVE_OUT, isRow } from "./spreadsheetLogic";

const ROWS_AT_A_TIME = 10;
const CELLS_SHOWN = 4;

interface FixRowsProps {
  rows: ProblemRow[];
  sheets: Sheet[];
  /** On the button that uses what was typed. */
  doneWords: string;
  onType: (row: ProblemRow, cells: Record<number, string>) => void;
  onLeaveOut?: (row: ProblemRow) => void;
}

export function FixRows({ rows, sheets, doneWords, onType, onLeaveOut }: FixRowsProps) {
  const [shown, setShown] = useState(ROWS_AT_A_TIME);
  const list = useRef<HTMLUListElement>(null);
  /** The row that was just answered, and its place in the list. */
  const answered = useRef<{ row: ProblemRow; place: number } | null>(null);

  // An answered row leaves the list, and the keyboard goes on to the next one instead of to the top of the page.
  useEffect(() => {
    const last = answered.current;
    answered.current = null;
    if (!last || rows.some(isRow(last.row)) || document.activeElement !== document.body) return;
    const next = list.current?.children[Math.min(last.place, list.current.children.length - 1)];
    next?.querySelector("input")?.focus();
  }, [rows]);

  const answer = (row: ProblemRow, place: number, act: () => void) => {
    answered.current = { row, place };
    act();
  };
  const manySheets = sheets.filter((sheet) => sheet.is_read).length > 1;
  const more = Math.min(rows.length - shown, ROWS_AT_A_TIME);
  return (
    <>
      <ul className="sheet-list sheet-fixes" ref={list}>
        {rows.slice(0, shown).map((row, place) => (
          <FixRow
            key={`${row.sheet} ${row.row}`}
            name={`${manySheets ? `${row.sheet}, row` : "Row"} ${row.row}`}
            row={row}
            columns={sheets.find((sheet) => sheet.name === row.sheet)?.columns ?? []}
            doneWords={doneWords}
            onType={(cells) => answer(row, place, () => onType(row, cells))}
            onLeaveOut={onLeaveOut && (() => answer(row, place, () => onLeaveOut(row)))}
          />
        ))}
      </ul>
      {more > 0 ? (
        <button className="btn2" onClick={() => setShown(shown + ROWS_AT_A_TIME)}>
          Show {more} more
        </button>
      ) : null}
    </>
  );
}

interface FixRowProps {
  name: string;
  row: ProblemRow;
  columns: SheetColumn[];
  doneWords: string;
  onType: (cells: Record<number, string>) => void;
  onLeaveOut?: () => void;
}

function FixRow({ name, row, columns, doneWords, onType, onLeaveOut }: FixRowProps) {
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [showsAll, setShowsAll] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const ours = columns.filter((column) => column.field && column.field !== LEAVE_OUT);
  const wrong = ours.filter((column) => row.columns.includes(column.index));
  const boxes = showsAll || !wrong.length ? ours : wrong;
  const inFile = (column: SheetColumn) => row.values[column.heading] ?? "";

  const use = () => {
    const changed = ours.filter(({ index }) => typed[index] !== undefined);
    const cells = changed.filter((column) => typed[column.index] !== inFile(column));
    if (cells.length) onType(Object.fromEntries(cells.map(({ index }) => [index, typed[index]])));
    else form.current?.querySelector("input")?.focus();
  };

  return (
    <li>
      <p>
        <strong>{name}</strong> <span aria-live="polite">{row.reason}</span>
        <span className="sheet-note">
          {Object.values(row.values).filter(Boolean).slice(0, CELLS_SHOWN).join(" · ")}
        </span>
      </p>
      <form
        ref={form}
        className="sheet-fix"
        aria-label={name}
        onSubmit={(event) => {
          event.preventDefault();
          use();
        }}
      >
        {boxes.map((column) => (
          <label key={column.index}>
            {column.heading}
            <input
              className="in"
              autoComplete="off"
              value={typed[column.index] ?? inFile(column)}
              onChange={(event) => setTyped({ ...typed, [column.index]: event.target.value })}
            />
          </label>
        ))}
        <span className="sheet-fix-buttons">
          <button className="btn2" type="submit">
            {doneWords}
          </button>
          {onLeaveOut ? (
            <button className="btn2" type="button" onClick={onLeaveOut}>
              Leave it out
            </button>
          ) : null}
          {boxes.length < ours.length ? (
            <button className="btn2" type="button" onClick={() => setShowsAll(true)}>
              Change other cells
            </button>
          ) : null}
        </span>
      </form>
    </li>
  );
}
