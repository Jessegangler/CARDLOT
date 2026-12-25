// Cards of the sheet that are in CARDLOT already: how many, and a question about each one that isn't sure.

import { formatCents } from "../purchase/purchaseLogic";
import type { AskedRow, Doubt, DoubtKind, Preview } from "./spreadsheetApi";
import { answerDoubt, answerRow, count, type Choices } from "./spreadsheetLogic";

const WHY: Record<DoubtKind, string> = {
  other_card: "The number is the same, but the card looks different",
  shared_number: "More than one card has this number",
  other_number: "One number is the same, but another one is not",
  looks_the_same: "The same title, price and date, without a number to be sure",
};

interface AlreadyInProps {
  again: Preview["again"];
  choices: Choices;
  onChange: (choices: Choices) => void;
}

export function AlreadyIn({ again, choices, onChange }: AlreadyInProps) {
  const { in_file, sure, doubts } = again;
  if (!sure.cards && !doubts.length) return null;
  const asked = doubts.reduce((sum, doubt) => sum + doubt.cards, 0);
  const isNew = in_file.cards - sure.cards - asked;
  const words = [
    sure.cards ? `${count(sure.cards, "of these is", "of these are")} already in` : "",
    asked ? count(asked, "may be in", "may be in") : "",
    count(isNew, "is new", "are new"),
  ].filter(Boolean);
  return (
    <section>
      <h3 className="lbl">Cards you already have here</h3>
      <p>
        <strong>{words.join(", ")}.</strong> Only the new ones come in, so nothing is doubled
        {asked ? ", unless you say so here" : ""}.
      </p>
      <p className="sheet-note">
        Cards that are in stay exactly as they are. A new price or status in your sheet does not change them.
      </p>
      {doubts.map((doubt) => (
        <DoubtRows key={doubt.kind} doubt={doubt} choices={choices} onChange={onChange} />
      ))}
    </section>
  );
}

function DoubtRows({ doubt, choices, onChange }: Omit<AlreadyInProps, "again"> & { doubt: Doubt }) {
  const { kind, rows, first_rows } = doubt;
  const isAskedByRow = rows <= first_rows.length;
  const bringsIn = (row: AskedRow) =>
    choices.bringIn.rows.find((answer) => answer.sheet === row.sheet && answer.row === row.row)?.bring_in ??
    choices.bringIn.doubts.includes(kind);
  // With an answer for every row, the choice for all of them only shows what they agree on.
  const answers = new Set(isAskedByRow ? first_rows.map(bringsIn) : [choices.bringIn.doubts.includes(kind)]);
  return (
    <div className="sheet-doubt">
      <p>
        <strong>
          {WHY[kind]} ({count(rows, "row")}).
        </strong>{" "}
        {rows === 1 ? "Is it" : "Are they"} in already?
      </p>
      {rows > 1 ? (
        <div className="sheet-doubt-all">
          For all {rows.toLocaleString("en-US")}:
          <InOrNot
            name={`${WHY[kind]}, all rows`}
            value={answers.size === 1 ? [...answers][0] : null}
            onChange={(bringIn) => onChange(answerDoubt(choices, doubt, bringIn))}
          />
        </div>
      ) : null}
      <ul className="sheet-list">
        {first_rows.map((row) => (
          <li key={`${row.sheet} ${row.row}`}>
            <span>
              Row {row.row}: <strong>{row.title}</strong>, {formatCents(row.cost_cents)}
              <span className="sheet-note">
                In CARDLOT: {row.serial}, {row.card_title}, {formatCents(row.card_cost_cents)}
              </span>
            </span>
            {isAskedByRow ? (
              <InOrNot
                name={`Row ${row.row}, ${row.title}`}
                value={bringsIn(row)}
                onChange={(bringIn) => onChange(answerRow(choices, row, bringIn))}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {isAskedByRow ? null : (
        <p className="sheet-note">
          And {(rows - first_rows.length).toLocaleString("en-US")} more. Your answer counts for all of them.
        </p>
      )}
    </div>
  );
}

interface InOrNotProps {
  name: string;
  /** Null when the rows have different answers. */
  value: boolean | null;
  onChange: (bringIn: boolean) => void;
}

function InOrNot({ name, value, onChange }: InOrNotProps) {
  return (
    <span className="sheet-in-or-not" role="radiogroup" aria-label={name}>
      {[false, true].map((bringIn) => (
        <label key={String(bringIn)} className="btn2 sheet-day">
          <input type="radio" name={name} checked={value === bringIn} onChange={() => onChange(bringIn)} />
          {bringIn ? "Bring in too" : "Already in"}
        </label>
      ))}
    </span>
  );
}
