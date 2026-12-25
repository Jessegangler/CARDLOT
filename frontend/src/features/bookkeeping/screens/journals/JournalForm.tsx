/** New, edit and copy a manual journal: title, date, and a grid of debits and credits that must be equal, as in Xero. */

import { useState } from "react";
import { booksApi, type Account, type Entry, type Journal } from "../../api";
import { money, todayIso } from "../../format";
import { AccountSelect, Card, ErrorNote, Field } from "../../ui";
import { useAction } from "../../useLoad";
import { blankLine, copyLine, formProblem, formTotals, toFormLine, toJournalInput, type FormLine } from "./journalView";

/** `journal` is the one being edited or copied. */
export type JournalFormMode = { kind: "new" } | { kind: "edit" | "copy"; journal: Journal };

const STARTING_LINES = 4;
const MINIMUM_LINES = 2;

const HEADINGS = { new: "New manual journal", edit: "Edit manual journal", copy: "New manual journal (copy)" };

const startingLines = () => Array.from({ length: STARTING_LINES }, blankLine);

export function JournalForm({
  mode,
  accounts,
  onClose,
  onSaved,
}: {
  mode: JournalFormMode;
  accounts: Account[];
  onClose: () => void;
  /** `keepOpen` when "Add another" is ticked: the form starts over instead of closing. */
  onSaved: (saved: Entry, keepOpen: boolean) => void;
}) {
  const from = mode.kind === "new" ? null : mode.journal;
  const [title, setTitle] = useState(from?.narration ?? "");
  const [entryDate, setEntryDate] = useState(from?.entry_date ?? todayIso());
  const [lines, setLines] = useState<FormLine[]>(() => from?.lines.map(toFormLine) ?? startingLines());
  const [useTitle, setUseTitle] = useState(mode.kind === "new");
  const [addAnother, setAddAnother] = useState(false);
  const [problem, setProblem] = useState("");
  const action = useAction();
  const totals = formTotals(lines);
  const editsPosted = mode.kind === "edit" && mode.journal.status === "posted";

  const update = (key: number, patch: Partial<FormLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  function save(postNow: boolean) {
    const found = formProblem(title, entryDate, lines);
    setProblem(found);
    if (found) return;
    const input = toJournalInput(title, entryDate, lines, useTitle, postNow);
    void action.run(async () => {
      const saved =
        mode.kind === "edit" ? await booksApi.editJournal(mode.journal.id, input) : await booksApi.createJournal(input);
      onSaved(saved, addAnother);
      if (addAnother) {
        setTitle("");
        setLines(startingLines());
      }
    });
  }

  return (
    <Card title={HEADINGS[mode.kind]}>
      <div className="bkRow jrnFormHead">
        <Field label="Journal title">
          <input className="in" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Date">
          <input className="in" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
        </Field>
      </div>
      <label className="bkRow">
        <input type="checkbox" checked={useTitle} onChange={(e) => setUseTitle(e.target.checked)} />
        Fill blank descriptions with the journal title
      </label>
      {editsPosted ? (
        <p className="bkMuted">
          This journal is already posted. Saving voids it and posts it again with your changes, so the original stays on
          file.
        </p>
      ) : null}

      <table className="bkTable jrnGrid bkStack">
        <thead>
          <tr>
            <th>Account</th>
            <th>Description</th>
            <th className="num">Debit</th>
            <th className="num">Credit</th>
            <th aria-label="Row buttons"></th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <FormRow
              key={line.key}
              line={line}
              row={index + 1}
              accounts={accounts}
              onChange={(patch) => update(line.key, patch)}
              onCopy={() => setLines([...lines.slice(0, index + 1), copyLine(line), ...lines.slice(index + 1)])}
              onRemove={
                lines.length > MINIMUM_LINES ? () => setLines(lines.filter((item) => item.key !== line.key)) : undefined
              }
            />
          ))}
        </tbody>
        <tfoot>
          <tr className="bkTotalRow">
            <td className="bkStackName">
              <button className="acctLink" onClick={() => setLines([...lines, blankLine()])}>
                Add a line
              </button>{" "}
              <button className="acctLink jrnClear" onClick={() => setLines(startingLines())}>
                Clear lines
              </button>
            </td>
            <td className="num">Total</td>
            <td className="num" data-label="Debit">
              {money(totals.debit)}
            </td>
            <td className="num" data-label="Credit">
              {money(totals.credit)}
            </td>
            <td></td>
          </tr>
        </tfoot>
      </table>
      {totals.debit === totals.credit ? null : (
        <p className="bkBad jrnOutBy">Out by {money(Math.abs(totals.debit - totals.credit))}</p>
      )}

      <ErrorNote text={problem || action.error} />
      <div className="bkRow jrnFormFoot">
        <button className="btn2" onClick={onClose}>
          Cancel
        </button>
        <span style={{ flex: "1" }}></span>
        {mode.kind === "edit" ? null : (
          <label className="bkRow">
            <input type="checkbox" checked={addAnother} onChange={(e) => setAddAnother(e.target.checked)} />
            Add another
          </label>
        )}
        {editsPosted ? null : (
          <button className="btn2" disabled={action.busy} onClick={() => save(false)}>
            Save as draft
          </button>
        )}
        <button className="btn" disabled={action.busy} onClick={() => save(true)}>
          {editsPosted ? "Save changes" : "Post"}
        </button>
      </div>
    </Card>
  );
}

/** One line. A line is a debit or a credit, so typing one side empties the other. */
function FormRow({
  line,
  row,
  accounts,
  onChange,
  onCopy,
  onRemove,
}: {
  line: FormLine;
  row: number;
  accounts: Account[];
  onChange: (patch: Partial<FormLine>) => void;
  onCopy: () => void;
  onRemove?: () => void;
}) {
  return (
    <tr>
      <td className="bkStackName">
        <AccountSelect
          accounts={accounts}
          value={line.accountId}
          onChange={(accountId) => onChange({ accountId })}
          label={`Account on line ${row}`}
        />
      </td>
      <td className="bkStackName" data-label="Description">
        <input
          className="in"
          aria-label={`Description on line ${row}`}
          value={line.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </td>
      <td className="num bkStackHalf" data-label="Debit">
        <input
          className="in num"
          inputMode="decimal"
          aria-label={`Debit on line ${row}`}
          value={line.debit}
          onChange={(e) => onChange({ debit: e.target.value, credit: "" })}
        />
      </td>
      <td className="num bkStackHalf" data-label="Credit">
        <input
          className="in num"
          inputMode="decimal"
          aria-label={`Credit on line ${row}`}
          value={line.credit}
          onChange={(e) => onChange({ credit: e.target.value, debit: "" })}
        />
      </td>
      <td className="jrnRowButtons">
        <button className="acctLink" aria-label={`Copy line ${row}`} title="Copy line" onClick={onCopy}>
          ⧉
        </button>
        <button
          className="acctLink"
          aria-label={`Remove line ${row}`}
          title="Remove line"
          disabled={!onRemove}
          onClick={onRemove}
        >
          ✕
        </button>
      </td>
    </tr>
  );
}
