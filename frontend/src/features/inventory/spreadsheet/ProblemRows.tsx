// The rows of a spreadsheet that can't become a card: why, and a file of them to fix later.

import { saveFile } from "../../../lib/apiClient";
import type { Preview, ProblemRow } from "./spreadsheetApi";
import { count, problemsCsv } from "./spreadsheetLogic";

const ROWS_SHOWN = 8;
const CELLS_SHOWN = 4;

export function DownloadProblems({ problems }: { problems: ProblemRow[] }) {
  const save = () => saveFile(new Blob([problemsCsv(problems)], { type: "text/csv" }), "rows-to-look-at.csv");
  return (
    <button className="btn2" onClick={save}>
      Download {problems.length === 1 ? "this row" : `these ${problems.length.toLocaleString("en-US")} rows`}
    </button>
  );
}

export function ProblemRows({ preview }: { preview: Preview }) {
  const { problems, sheets, totals } = preview;
  const more = totals.problem_rows - Math.min(problems.length, ROWS_SHOWN);
  const manySheets = sheets.filter((sheet) => sheet.is_read).length > 1;
  return (
    <section className="sheet-problems">
      <h3 className="lbl">{count(totals.problem_rows, "row needs", "rows need")} a look</h3>
      <p>
        {totals.problem_rows === 1 ? "It is" : "They are"} left out, and the other cards still come in. You can fix your
        sheet now and choose it again, or download {totals.problem_rows === 1 ? "this row" : "these rows"}, fix{" "}
        {totals.problem_rows === 1 ? "it" : "them"} later and bring in that file.
      </p>
      <ul className="sheet-list">
        {problems.slice(0, ROWS_SHOWN).map((problem) => (
          <li key={`${problem.sheet} ${problem.row}`}>
            <span>
              <strong>
                {manySheets ? `${problem.sheet}, row` : "Row"} {problem.row}
              </strong>{" "}
              {problem.reason}
              <span className="sheet-note">
                {Object.values(problem.values).filter(Boolean).slice(0, CELLS_SHOWN).join(" · ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="sheet-note">And {more.toLocaleString("en-US")} more.</p> : null}
      <DownloadProblems problems={problems} />
    </section>
  );
}
