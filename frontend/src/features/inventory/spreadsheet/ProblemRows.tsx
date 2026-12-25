// The rows of a spreadsheet that need a look: type the right value here, leave them out, or download them for later.

import { saveFile } from "../../../lib/apiClient";
import { FixRows } from "./FixRows";
import type { Preview, ProblemRow } from "./spreadsheetApi";
import {
  count,
  isRow,
  leaveOutRow,
  problemsCsv,
  putRowBack,
  settledRows,
  typeInRow,
  type Choices,
  type RowPlace,
} from "./spreadsheetLogic";

/** With more rows than this, a spreadsheet is a better place to fix them. */
const EASY_TO_TYPE = 40;

export function DownloadProblems({ problems }: { problems: ProblemRow[] }) {
  const save = () => saveFile(new Blob([problemsCsv(problems)], { type: "text/csv" }), "rows-to-look-at.csv");
  return (
    <button className="btn2" onClick={save}>
      Download {problems.length === 1 ? "this row" : `these ${problems.length.toLocaleString("en-US")} rows`}
    </button>
  );
}

interface ProblemRowsProps {
  preview: Preview;
  choices: Choices;
  onChange: (choices: Choices) => void;
}

export function ProblemRows({ preview, choices, onChange }: ProblemRowsProps) {
  const { problems, left_blank, sheets, totals } = preview;
  const rows = totals.problem_rows;
  const blanks = left_blank.length + preview.more_left_blank;
  const type = (row: ProblemRow, cells: Record<number, string>) => onChange(typeInRow(choices, row, cells));
  return (
    <>
      {rows ? (
        <section className="sheet-problems">
          <h3 className="lbl">{count(rows, "row needs", "rows need")} a look</h3>
          <p>
            Type the right value and {rows === 1 ? "it joins" : "they join"} the other cards. Until then{" "}
            {rows === 1 ? "it stays" : "they stay"} out, and the rest still comes in.
          </p>
          {rows > EASY_TO_TYPE ? (
            <p>
              <strong>That is a lot to type here.</strong> It is easier to download them, fix them in your spreadsheet
              program and bring in that file after this one.
            </p>
          ) : null}
          <p>
            <DownloadProblems problems={problems} />
          </p>
          <FixRows
            rows={problems}
            sheets={sheets}
            doneWords="Add this card"
            onType={type}
            onLeaveOut={(row) => onChange(leaveOutRow(choices, row))}
          />
        </section>
      ) : null}
      {blanks ? (
        <section>
          <details>
            <summary>{count(blanks, "card comes in", "cards come in")} with a cell I couldn&apos;t read</summary>
            <p>You can type it here, or leave it as it is.</p>
            <FixRows rows={left_blank} sheets={sheets} doneWords="Use this" onType={type} />
          </details>
        </section>
      ) : null}
      <SettledRows preview={preview} choices={choices} onChange={onChange} />
    </>
  );
}

function SettledRows({ preview, choices, onChange }: ProblemRowsProps) {
  const rows = settledRows(choices, preview.problems);
  if (!rows.length) return null;
  const manySheets = preview.sheets.filter((sheet) => sheet.is_read).length > 1;
  const what = (place: RowPlace) => {
    if (choices.leaveOut.some(isRow(place))) return "left out";
    const columns = preview.sheets.find((sheet) => sheet.name === place.sheet)?.columns ?? [];
    const headingOf = (index: number) => columns.find((column) => column.index === index)?.heading ?? "A cell";
    return choices.typed
      .filter(isRow(place))
      .map(({ column, value }) => `${headingOf(column)} is now ${value.trim() || "empty"}`)
      .join(", ");
  };
  return (
    <section>
      <h3 className="lbl">What you changed</h3>
      <ul className="sheet-list">
        {rows.map((place) => (
          <li key={`${place.sheet} ${place.row}`}>
            <span className="sheet-changed">
              <strong>
                {manySheets ? `${place.sheet}, row` : "Row"} {place.row}
              </strong>
              : {what(place)}
            </span>
            <button
              className="btn2"
              aria-label={`Undo row ${place.row}`}
              onClick={() => onChange(putRowBack(choices, place))}
            >
              Undo
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
