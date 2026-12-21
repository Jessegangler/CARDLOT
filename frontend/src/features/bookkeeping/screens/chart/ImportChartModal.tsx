/**
 * Import a chart of accounts, in Xero's steps: get the template (or Xero's own export), pick the file, check what
 * it will change, then import. The server imports every row or none.
 */

import { useState } from "react";
import { booksApi, type ChartImport } from "../../api";
import { ErrorNote, Field, Modal } from "../../ui";
import { useAction } from "../../useLoad";

export function ImportChartModal({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ChartImport | null>(null);
  const action = useAction();
  const changes = preview ? preview.added.length + preview.updated.length : 0;
  const canImport = preview !== null && preview.problems.length === 0 && changes > 0;

  function pick(chosen: File | null) {
    setFile(chosen);
    setPreview(null);
  }

  function check() {
    if (file) action.run(async () => setPreview(await booksApi.importChart(file, false)));
  }

  function runImport() {
    if (file) action.run(() => booksApi.importChart(file, true), onImported);
  }

  return (
    <Modal
      title="Import your chart of accounts"
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          {preview ? (
            <button className="btn" disabled={action.busy || !canImport} onClick={runImport}>
              Import {changes} {changes === 1 ? "change" : "changes"}
            </button>
          ) : (
            <button className="btn" disabled={action.busy || !file} onClick={check}>
              Check the file
            </button>
          )}
        </>
      }
    >
      <ol className="bkSteps">
        <li>
          Export your chart from Xero (Accounting › Chart of accounts › Export), or start from{" "}
          <button className="acctLink" onClick={() => action.run(booksApi.downloadChartTemplate)}>
            the blank template
          </button>
          .
        </li>
        <li>Edit it in Excel or Google Sheets if you need to, and save it as CSV.</li>
        <li>
          <Field label="The file to import (.csv)">
            <input type="file" accept=".csv" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </Field>
        </li>
      </ol>
      <p className="bkMuted">
        Accounts are matched by code (bank accounts without a code, by name). New codes are added; changed names, types,
        tax rates and descriptions are updated. Nothing is deleted.
      </p>
      {preview ? <ImportPreview preview={preview} /> : null}
      <ErrorNote text={action.error} />
    </Modal>
  );
}

function ImportPreview({ preview }: { preview: ChartImport }) {
  if (preview.problems.length) {
    return (
      <div className="acctWarn" role="alert">
        <b>Nothing can be imported until these rows are fixed:</b>
        <ul>
          {preview.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div>
      <ImportList title="New accounts" names={preview.added} />
      <ImportList title="Accounts updated" names={preview.updated} />
      <div className="bkMuted">{preview.unchanged} accounts already match and stay as they are.</div>
    </div>
  );
}

function ImportList({ title, names }: { title: string; names: string[] }) {
  if (!names.length) return null;
  return (
    <details open={names.length <= 10}>
      <summary>
        <b>
          {title}: {names.length}
        </b>
      </summary>
      <ul className="bkImportList">
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </details>
  );
}
