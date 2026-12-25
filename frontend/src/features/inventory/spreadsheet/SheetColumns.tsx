// One sheet's columns: their heading, what it becomes here, and an example. A guess is marked, with the reason.

import type { Preview, Sheet } from "./spreadsheetApi";
import { LEAVE_OUT, changeColumn, type Choices } from "./spreadsheetLogic";

/** A select has only texts, and "" stands for the null of an extra field. */
const EXTRA_FIELD = "";
const SAMPLES_SHOWN = 2;

interface SheetColumnsProps {
  sheet: Sheet;
  title: string;
  fields: Preview["fields"];
  choices: Choices;
  onChange: (choices: Choices) => void;
}

export function SheetColumns({ sheet, title, fields, choices, onChange }: SheetColumnsProps) {
  const chosen = new Map(
    choices.corrections.filter((each) => each.sheet === sheet.name).map((each) => [each.column, each.field]),
  );
  return (
    <section>
      <h3 className="lbl">{title}</h3>
      {sheet.recognised_as ? <p className="sheet-note">This looks like {sheet.recognised_as}.</p> : null}
      {sheet.columns.some((column) => column.as_last_time) ? (
        <p className="sheet-note">You brought in a sheet with these columns before, so they are read as last time.</p>
      ) : null}
      <table className="sheet-columns">
        <thead>
          <tr>
            <th>Your column</th>
            <th>In CARDLOT</th>
            <th>Example</th>
          </tr>
        </thead>
        <tbody>
          {sheet.columns.map((column) => {
            const field = chosen.has(column.index) ? chosen.get(column.index) : column.field;
            const isGuess = column.sureness === "guess" && !chosen.has(column.index);
            return (
              <tr key={column.index} className={isGuess ? "guess" : ""}>
                <td>{column.heading}</td>
                <td>
                  <select
                    className="in"
                    aria-label={`What "${column.heading}" is`}
                    value={field ?? EXTRA_FIELD}
                    onChange={(event) =>
                      onChange(changeColumn(choices, sheet.name, column.index, event.target.value || null))
                    }
                  >
                    <option value={EXTRA_FIELD}>Keep as an extra field</option>
                    <option value={LEAVE_OUT}>Leave out</option>
                    <optgroup label="A field in CARDLOT">
                      {fields.map(({ key, label }) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  {isGuess ? <span className="sheet-guess">Is this right? {column.why}</span> : null}
                </td>
                <td className="sheet-samples">{column.samples.slice(0, SAMPLES_SHOWN).join(", ")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
