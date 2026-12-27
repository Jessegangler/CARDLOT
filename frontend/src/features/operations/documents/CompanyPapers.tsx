// The company's papers in Operations › Documents (#151): folders, search, upload, and a "Deleted" list to restore from.
// The rules, and what the accountant's login may see, are kept by the server (backend/cardlot/services/documents.py).

import { useState } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { DocumentRow } from "./DocumentRow";
import { loadDocuments, type CompanyDocument } from "./documentsApi";
import { UploadDocument } from "./UploadDocument";
import "./documents.css";

const ALL = "";
const DELETED = "Deleted";

interface CompanyPapersProps {
  canChange: boolean;
  /** What to look for when it opens: a paper picked under "Runs out soon", or "". */
  startSearch: string;
  /** Called after each change, for what else shows the papers. */
  changed: () => void;
  /** Goes up when an expense was saved, which can be what a renewal cost. */
  expensesSaved: number;
  logExpense?: (document: CompanyDocument) => void;
}

export function CompanyPapers({ canChange, startSearch, changed, expensesSaved, logExpense }: CompanyPapersProps) {
  const [search, setSearch] = useState(startSearch);
  /** A folder's name, ALL or DELETED. */
  const [shown, setShown] = useState(ALL);
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState("");
  const { busy, error, run, clearError } = useAction();
  const showsDeleted = shown === DELETED;
  const list = useLoad(
    async () => ({ ...(await loadDocuments(search.trim(), showsDeleted)), areDeleted: showsDeleted }),
    `${showsDeleted}|${search.trim()}|${expensesSaved}`,
  );

  const folders = list.data?.folders ?? [];
  const openFolders = folders.filter((each) => !list.data?.hidden_folders?.includes(each));
  // While the other list loads, the one before it must not show under the new heading.
  const found = list.data?.areDeleted === showsDeleted ? list.data.documents : [];
  const inFolder = shown === ALL || showsDeleted ? found : found.filter((each) => each.folder === shown);

  /** Runs one step, then says what was done and reads the list again. */
  const act = (step: () => Promise<unknown>, message: string) => {
    setDone("");
    return run(step, () => {
      setDone(message);
      list.reload();
      changed();
    });
  };
  const show = (next: string) => {
    setShown(next);
    setDone("");
    clearError();
  };
  const chip = (value: string, label: string) => (
    <button
      key={label}
      className={value === shown ? "chip papers-chip on" : "chip papers-chip"}
      aria-pressed={value === shown}
      onClick={() => show(value)}
    >
      {label}
    </button>
  );
  const count = (folder: string) => found.filter((each) => each.folder === folder).length;

  return (
    <div className="papers">
      <div className="papers-top">
        <label className="papers-search">
          <span className="lbl">Search</span>
          <input
            className="in"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Part of the name"
          />
        </label>
        {canChange && openFolders.length > 0 && !uploading ? (
          <button className="btn" onClick={() => setUploading(true)}>
            + Upload a document
          </button>
        ) : null}
      </div>
      {uploading ? (
        <UploadDocument
          folders={openFolders}
          startFolder={openFolders.includes(shown) ? shown : ""}
          close={() => setUploading(false)}
          uploaded={(document) => {
            setUploading(false);
            setSearch("");
            show(document.folder);
            setDone(`${document.name} is in ${document.folder}.`);
            list.reload();
            changed();
          }}
        />
      ) : null}
      <div className="papers-chips" role="group" aria-label="Folders">
        {chip(ALL, "All folders")}
        {folders.map((folder) => chip(folder, showsDeleted ? folder : `${folder} (${count(folder)})`))}
        {canChange ? chip(DELETED, DELETED) : null}
      </div>
      {error || list.error ? (
        <div className="papers-error" role="alert">
          {error || list.error}
        </div>
      ) : null}
      {done ? <div role="status">{done}</div> : null}
      {inFolder.map((document) => (
        <DocumentRow
          key={document.id}
          document={document}
          folders={openFolders}
          canChange={canChange}
          busy={busy}
          act={act}
          logExpense={logExpense}
        />
      ))}
      {list.data && !list.loading && inFolder.length === 0 ? (
        <div className="papers-empty">{emptyText(search.trim(), shown)}</div>
      ) : null}
      {!list.data && list.loading ? <div className="papers-empty">Loading…</div> : null}
    </div>
  );
}

function emptyText(search: string, shown: string): string {
  if (search) return `Nothing here has “${search}” in its name.`;
  if (shown === DELETED) return "Nothing is deleted.";
  return shown === ALL ? "No documents yet" : `No documents yet in ${shown}`;
}
