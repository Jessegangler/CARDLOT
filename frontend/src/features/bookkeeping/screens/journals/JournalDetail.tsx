/** What a journal in the list opens to: its debits and credits, what can be done with it, its files and its history. */

import { useState } from "react";
import { attachReceipt, listReceipts, openReceipt } from "../../../../lib/receiptsApi";
import { serverTime } from "../../../../lib/serverTime";
import { booksApi, type HistoryRow, type Journal } from "../../api";
import { accountLabel, money, todayIso } from "../../format";
import { ErrorNote, LoadState } from "../../ui";
import { useAction, useLoad } from "../../useLoad";
import { canEdit, journalNumber } from "./journalView";

/** The audit log's words for what happened, as the History panel says them. */
const HISTORY_LABELS: Record<string, string> = {
  "entry.draft": "Created",
  "entry.update": "Edited",
  "entry.post": "Posted",
  "entry.reverse": "Reversed",
  "entry.void": "Voided",
  "entry.replace": "Edited",
  "entry.note": "Note",
  "receipt.attach": "File added",
};

export function JournalDetail({
  journal,
  isApprover,
  onEdit,
  onCopy,
  onChanged,
}: {
  journal: Journal;
  isApprover: boolean;
  onEdit: () => void;
  onCopy: () => void;
  onChanged: () => void;
}) {
  return (
    <div className="jrnDetail">
      <div className="bkMuted">
        {journalNumber(journal)} · {describeOrigin(journal)}
      </div>
      <JournalLines journal={journal} />
      {isApprover ? <JournalActions journal={journal} onEdit={onEdit} onCopy={onCopy} onChanged={onChanged} /> : null}
      <div className="jrnPanels">
        <FilesPanel journal={journal} onChanged={onChanged} />
        <HistoryPanel journal={journal} />
      </div>
    </div>
  );
}

/** The journal's lines with their debits and credits side by side, and the totals. */
export function JournalLines({ journal }: { journal: Pick<Journal, "lines" | "total_cents"> }) {
  return (
    <div className="wide-table">
      <table className="bkTable jrnLines bkStack">
        <thead>
          <tr>
            <th>Account</th>
            <th>Description</th>
            <th>Tax rate</th>
            <th className="num">Debit</th>
            <th className="num">Credit</th>
          </tr>
        </thead>
        <tbody>
          {journal.lines.map((line) => (
            <tr key={line.id}>
              <td className="bkStackName">{accountLabel({ code: line.account_code, name: line.account_name })}</td>
              <td>{line.description}</td>
              <td>{line.tax_rate}</td>
              <td className="num" data-label="Debit">
                {line.debit_cents ? money(line.debit_cents) : ""}
              </td>
              <td className="num" data-label="Credit">
                {line.credit_cents ? money(line.credit_cents) : ""}
              </td>
            </tr>
          ))}
          <tr className="bkTotalRow">
            <td colSpan={3}>Total</td>
            <td className="num" data-label="Debit">
              {money(journal.total_cents)}
            </td>
            <td className="num" data-label="Credit">
              {money(journal.total_cents)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function JournalActions({
  journal,
  onEdit,
  onCopy,
  onChanged,
}: {
  journal: Journal;
  onEdit: () => void;
  onCopy: () => void;
  onChanged: () => void;
}) {
  const action = useAction();
  const [reversalDate, setReversalDate] = useState<string | null>(null);
  const editable = canEdit(journal);
  const isDraft = journal.status === "draft";
  const change = (run: () => Promise<unknown>) => action.run(run, onChanged);

  return (
    <>
      <div className="bkRow">
        {isDraft ? (
          <button className="btn" disabled={action.busy} onClick={() => change(() => booksApi.postEntry(journal.id))}>
            Post
          </button>
        ) : null}
        {editable ? (
          <button className="btn2" onClick={onEdit}>
            Edit
          </button>
        ) : null}
        <button className="btn2" onClick={onCopy}>
          Copy
        </button>
        {journal.status === "posted" && journal.source !== "xero_history" && journal.source !== "reversal" ? (
          <button className="btn2" onClick={() => setReversalDate(reversalDate === null ? todayIso() : null)}>
            Reverse
          </button>
        ) : null}
        {isDraft ? (
          <button
            className="btn2"
            disabled={action.busy}
            onClick={() => change(() => booksApi.deleteDraft(journal.id))}
          >
            Delete
          </button>
        ) : null}
        {editable && !isDraft ? (
          <button
            className="btn2"
            disabled={action.busy}
            onClick={() => change(() => booksApi.changeJournals("void", [journal.id]))}
          >
            Void
          </button>
        ) : null}
      </div>
      {reversalDate === null ? null : (
        <div className="bkRow">
          <label className="bkRow">
            Take it back on
            <input
              className="in"
              type="date"
              value={reversalDate}
              onChange={(e) => setReversalDate(e.target.value)}
              style={{ width: "auto" }}
            />
          </label>
          <button
            className="btn"
            disabled={action.busy || !reversalDate}
            onClick={() => change(() => booksApi.reverseEntry(journal.id, reversalDate))}
          >
            Post the reversal
          </button>
        </div>
      )}
      <ErrorNote text={action.error} />
    </>
  );
}

function FilesPanel({ journal, onChanged }: { journal: Journal; onChanged: () => void }) {
  const files = useLoad(() => listReceipts(journal.id), String(journal.id));
  const action = useAction();

  function upload(file: File | undefined) {
    if (!file) return;
    void action.run(
      () => attachReceipt(journal.id, file),
      () => {
        files.reload();
        onChanged();
      },
    );
  }

  return (
    <section>
      <div className="acctHead">
        <b>Files</b>
        <label className="acctLink">
          Upload a file
          <input
            type="file"
            hidden
            accept="image/*,application/pdf"
            disabled={action.busy}
            onChange={(e) => {
              upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <ErrorNote text={action.error} />
      <LoadState
        loading={files.loading}
        error={files.error}
        empty={files.data?.length === 0}
        emptyText="No files. A photo or a PDF can be kept with the journal."
      >
        <ul className="jrnList">
          {(files.data ?? []).map((file) => (
            <li key={file.id}>
              <button className="acctLink" onClick={() => action.run(() => openReceipt(file))}>
                {file.file_name}
              </button>
            </li>
          ))}
        </ul>
      </LoadState>
    </section>
  );
}

function HistoryPanel({ journal }: { journal: Journal }) {
  // Posting or voiding adds to the history, so it loads again when the status changes.
  const history = useLoad(() => booksApi.journalHistory(journal.id), `${journal.id}|${journal.status}`);
  const [note, setNote] = useState("");
  const action = useAction();

  return (
    <section>
      <b>History and notes</b>
      <LoadState
        loading={history.loading}
        error={history.error}
        empty={history.data?.length === 0}
        emptyText="Nothing yet."
      >
        <ul className="jrnList">
          {(history.data ?? []).map((row, index) => (
            <li key={index}>
              <b>{HISTORY_LABELS[row.action] ?? row.action}</b> {historyDetail(row)}
              <div className="bkMuted">
                {row.username} · {atTime(row.at)}
              </div>
            </li>
          ))}
        </ul>
      </LoadState>
      <form
        className="bkRow"
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(
            () => booksApi.addJournalNote(journal.id, note),
            () => {
              setNote("");
              history.reload();
            },
          );
        }}
      >
        <input
          className="in jrnNote"
          aria-label="Note"
          placeholder="Add a note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button className="btn2" disabled={action.busy || !note.trim()}>
          Add note
        </button>
      </form>
      <ErrorNote text={action.error} />
    </section>
  );
}

function describeOrigin(journal: Journal): string {
  switch (journal.source) {
    case "manual":
      return "Written by hand";
    case "cogs":
      return "Cost of goods sold, written by the app";
    case "write_off":
      return "Lost, damaged or given away, written by the app";
    case "reversal":
      return "Reversal";
    case "xero_history":
      return "Came over from Xero, so it can be copied but not changed";
    default:
      return "Written by the app, waiting to be posted";
  }
}

/** Notes and links to other entries are worth reading; the rest of the log repeats the journal's own title. */
function historyDetail(row: HistoryRow): string {
  return ["entry.note", "entry.replace", "receipt.attach"].includes(row.action) ? row.detail : "";
}

function atTime(iso: string): string {
  return serverTime(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}
