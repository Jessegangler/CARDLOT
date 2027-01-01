/** Every past entry from QuickBooks (#432): pick its Journal report, say where each account goes, and bring it in. */

import { useState } from "react";
import { booksApi, type HistoryPreview } from "../../api";
import { shortDate } from "../../format";
import { ErrorNote, LoadState } from "../../ui";
import { useAction, useLoad } from "../../useLoad";
import { FileRow } from "./BalancesFromFile";
import { choiceOf, rowFromFile, type Row } from "./startLogic";

export function QuickBooksHistory({ onImported }: { onImported: () => void }) {
  const accounts = useLoad(() => booksApi.accounts());
  const options = useLoad(() => booksApi.accountOptions());
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<HistoryPreview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [done, setDone] = useState("");
  const reading = useAction();
  const saving = useAction();
  const undecided = rows.filter((row) => !row.target).length;

  function read(picked: File | undefined) {
    setPreview(null);
    setDone("");
    saving.clearError();
    if (!picked) return;
    reading.run(async () => {
      const found = await booksApi.previewQuickBooksHistory(picked);
      setFile(picked);
      setPreview(found);
      setRows(found.accounts.map(rowFromFile));
    });
  }

  function save() {
    if (!file) return;
    const goesTo = rows.map((row) => ({ row: row.row, ...choiceOf(row.target, row.name, row.number) }));
    saving.run(async () => {
      const result = await booksApi.importQuickBooksHistory(file, goesTo);
      setPreview(null);
      setDone(
        `${result.entries.toLocaleString("en-US")} entries are in, from ${shortDate(result.first_day)} to ` +
          `${shortDate(result.last_day)}.`,
      );
      accounts.reload();
    }, onImported);
  }

  return (
    <>
      <label className="recField">
        <span>QuickBooks Journal report</span>
        <input type="file" accept=".xlsx,.csv" onChange={(e) => read(e.target.files?.[0])} />
      </label>
      {reading.busy ? <p className="bkMuted">Reading…</p> : null}
      <ErrorNote text={reading.error} />
      {done ? (
        <p className="bkOk" role="status">
          ✓ {done} Did this add a new bank account? Pick it in Settings › My business, so sales land there.
        </p>
      ) : null}
      {preview ? (
        <LoadState
          loading={accounts.loading || options.loading}
          error={accounts.error || options.error}
          empty={!accounts.data || !options.data}
        >
          <p>
            {preview.entries.toLocaleString("en-US")} entries, from {shortDate(preview.first_day)} to{" "}
            {shortDate(preview.last_day)}. Is this where each account goes?
          </p>
          <div className="startScroll">
            <table className="bkTable">
              <thead>
                <tr>
                  <th>In your file</th>
                  <th className="num">Debit</th>
                  <th className="num">Credit</th>
                  <th>Goes to</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <FileRow
                    key={row.row}
                    row={row}
                    chart={{ accounts: accounts.data ?? [], kindByType: options.data?.kind_by_type ?? {} }}
                    onChange={(changes) =>
                      setRows(rows.map((each, place) => (place === index ? { ...each, ...changes } : each)))
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
          {undecided ? (
            <p className="acctWarn">
              Say where {undecided === 1 ? "1 account goes" : `${undecided} accounts go`}: CARDLOT isn&apos;t sure.
            </p>
          ) : (
            <p className="bkMuted">Check this first: entries that are in can&apos;t be changed or taken out.</p>
          )}
          <button className="btn startSave" disabled={saving.busy || undecided > 0} onClick={save}>
            {saving.busy ? "Bringing them in…" : `Bring in ${preview.entries.toLocaleString("en-US")} entries`}
          </button>
        </LoadState>
      ) : null}
      <ErrorNote text={saving.error} />
    </>
  );
}
