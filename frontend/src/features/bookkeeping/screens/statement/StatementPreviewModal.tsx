/**
 * What a statement says, before any of it is saved: the questions CARDLOT can't answer from the file, what each column
 * is, and the lines that would come in. Every answer reads the file again on the server.
 */

import { useState } from "react";
import { booksApi, type Account, type StatementAnswers, type StatementPreview } from "../../api";
import { money, shortDate } from "../../format";
import { ErrorNote, Field, Modal } from "../../ui";
import { useAction } from "../../useLoad";

/** Can be more than one column: what was bought, and the note with it. */
const SEVERAL = "description";

interface Props {
  file: File;
  account: Account;
  firstPreview: StatementPreview;
  onClose: () => void;
  onImported: (summary: string) => void;
}

export function StatementPreviewModal({ file, account, firstPreview, onClose, onImported }: Props) {
  const [answers, setAnswers] = useState<StatementAnswers>({ columns: {} });
  const [preview, setPreview] = useState(firstPreview);
  const [bringInDoubts, setBringInDoubts] = useState(false);
  const reading = useAction();
  const saving = useAction();
  const { new: fresh, maybe_in: doubts } = preview;
  const comingIn = (fresh?.count ?? 0) + (bringInDoubts ? (doubts?.count ?? 0) : 0);
  const importWords = preview.is_clear ? `Import ${comingIn} ${comingIn === 1 ? "line" : "lines"}` : "Import";
  // While an answer is on its way, the lines on the screen are not the ones it would save.
  const canSave = preview.is_clear && !reading.busy && !reading.error && !saving.busy;

  function answer(changes: Partial<StatementAnswers>) {
    const changed = { ...answers, ...changes };
    setAnswers(changed);
    setBringInDoubts(false);
    void reading.run(async () => setPreview(await booksApi.previewStatement(file, account.id, changed)));
  }

  function chooseColumn(index: number, chosen: string) {
    const others = Object.entries(answers.columns).filter(([, column]) => column !== chosen || chosen === SEVERAL);
    answer({ columns: { ...Object.fromEntries(others), [index]: chosen || null } });
  }

  function save() {
    void saving.run(async () => {
      const result = await booksApi.importStatement(file, account.id, answers, { seen: preview.seen, bringInDoubts });
      onImported(`${result.added} statement lines added, ${result.already_in} already imported.`);
    });
  }

  return (
    <Modal
      title={`${file.name}, for ${account.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!canSave} onClick={save}>
            {saving.busy ? "Importing…" : importWords}
          </button>
        </>
      }
    >
      {preview.warnings.map((warning) => (
        <p key={warning} className="acctWarn">
          {warning}
        </p>
      ))}
      {preview.missing.length ? (
        <p className="acctWarn">
          CARDLOT can&apos;t find {preview.missing.join(" and ")}. Say below which column it is.
        </p>
      ) : null}
      {preview.asks_day_first || preview.day_first !== null ? (
        <Question
          label="Which date is 3/4/2026 on this statement?"
          answer={answers.dayFirst ?? preview.day_first}
          no="March 4"
          yes="April 3"
          onAnswer={(dayFirst) => answer({ dayFirst })}
        />
      ) : null}
      {preview.asks_plus_is_out || preview.plus_is_out !== null ? (
        <Question
          label="How does this statement show something you paid for?"
          answer={answers.plusIsOut ?? preview.plus_is_out}
          no="With a minus: -25.00"
          yes="Without a minus: 25.00"
          onAnswer={(plusIsOut) => answer({ plusIsOut })}
        />
      ) : null}
      <ErrorNote text={reading.error || saving.error} />
      <Columns preview={preview} onChoose={chooseColumn} />
      {preview.is_clear && fresh && doubts ? (
        <>
          <h3 className="startHeading">
            {fresh.count} new {fresh.count === 1 ? "line" : "lines"}: {money(fresh.money_in_cents)} in,{" "}
            {money(fresh.money_out_cents)} out
          </h3>
          <Lines lines={fresh.lines} more={fresh.count - fresh.lines.length} />
          {preview.already_in ? <p className="bkMuted">{preview.already_in} are in already and stay out.</p> : null}
          {doubts.count ? (
            <div className="acctWarn">
              {doubts.count} may be in already: the same day and amount, in other words.
              <Lines lines={doubts.lines} more={doubts.count - doubts.lines.length} />
              <label className="startOwners">
                <input type="checkbox" checked={bringInDoubts} onChange={(e) => setBringInDoubts(e.target.checked)} />
                These are other payments. Bring them in too.
              </label>
            </div>
          ) : null}
        </>
      ) : null}
      {preview.left_out_count ? (
        <details>
          <summary>{preview.left_out_count} rows of the file are left out</summary>
          <table className="bkTable">
            <tbody>
              {preview.left_out.map((row) => (
                <tr key={row.row}>
                  <td>Row {row.row}</td>
                  <td>{row.reason}</td>
                  <td>{row.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </Modal>
  );
}

function Question(props: {
  label: string;
  answer: boolean | null;
  yes: string;
  no: string;
  onAnswer: (yes: boolean) => void;
}) {
  const { label, answer, yes, no, onAnswer } = props;
  return (
    <Field label={label}>
      <select
        className="in"
        value={answer === null ? "" : String(answer)}
        onChange={(e) => onAnswer(e.target.value === "true")}
      >
        <option value="" disabled>
          Pick one
        </option>
        <option value="false">{no}</option>
        <option value="true">{yes}</option>
      </select>
    </Field>
  );
}

function Columns({
  preview,
  onChoose,
}: {
  preview: StatementPreview;
  onChoose: (index: number, chosen: string) => void;
}) {
  return (
    <details open={preview.missing.length > 0}>
      <summary>What each column is</summary>
      <table className="bkTable">
        <tbody>
          {preview.columns.map(({ index, heading, column, samples }) => (
            <tr key={index}>
              <td>
                {heading}
                <br />
                <span className="bkMuted">{samples.join(", ")}</span>
              </td>
              <td>
                <select
                  className="in"
                  aria-label={heading}
                  value={column ?? ""}
                  onChange={(e) => onChoose(index, e.target.value)}
                >
                  <option value="">Not used</option>
                  {Object.entries(preview.choices).map(([key, words]) => (
                    <option key={key} value={key}>
                      {words}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

type Line = NonNullable<StatementPreview["new"]>["lines"][number];

function Lines({ lines, more }: { lines: Line[]; more: number }) {
  if (!lines.length) return null;
  return (
    <div className="startScroll">
      <table className="bkTable">
        <tbody>
          {lines.map((line) => (
            <tr key={line.row}>
              <td>{shortDate(line.line_date)}</td>
              <td>{line.description}</td>
              <td className="num">{money(line.amount_cents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {more > 0 ? <p className="bkMuted">And {more} more.</p> : null}
    </div>
  );
}
