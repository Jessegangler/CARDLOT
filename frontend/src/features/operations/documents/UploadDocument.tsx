// The upload form in Documents: pick a folder and a file. A refused file stays picked, with the reason under it.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { ACCEPTED_FILES, uploadDocument, type CompanyDocument } from "./documentsApi";
import { BLANK_EXPIRY, expiryOf } from "./expiry";
import { ExpiryFields } from "./ExpiryForms";

interface UploadDocumentProps {
  folders: string[];
  /** The folder that is open, or "" to have the person pick one. */
  startFolder: string;
  close: () => void;
  uploaded: (document: CompanyDocument) => void;
}

export function UploadDocument({ folders, startFolder, close, uploaded }: UploadDocumentProps) {
  const [folder, setFolder] = useState(startFolder);
  const [file, setFile] = useState<File | null>(null);
  const [expires, setExpires] = useState(false);
  const [draft, setDraft] = useState(BLANK_EXPIRY);
  const { busy, error, run } = useAction();
  const expiry = expires ? expiryOf(draft) : null;
  const ready = file && folder && (!expires || expiry);

  const upload = () => {
    if (file && ready) void run(async () => uploaded(await uploadDocument(file, folder, expiry)));
  };
  return (
    <div className="papers-upload">
      <label>
        <span className="lbl">Folder</span>
        <select className="in" value={folder} onChange={(event) => setFolder(event.target.value)}>
          <option value="">Pick a folder</option>
          {folders.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        <span className="lbl">File</span>
        <input
          className="in"
          type="file"
          accept={ACCEPTED_FILES}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      <label className="papers-tick">
        <input type="checkbox" checked={expires} onChange={(event) => setExpires(event.target.checked)} />
        This expires
      </label>
      {expires ? <ExpiryFields draft={draft} change={setDraft} /> : null}
      <div className="papers-actions">
        <button className="btn" onClick={upload} disabled={busy || !ready}>
          {busy ? "Uploading…" : "Upload"}
        </button>
        <button className="btn2" onClick={close} disabled={busy}>
          Cancel
        </button>
      </div>
      <small>PDF, picture, Word, Excel, CSV or ZIP, up to 50 MB.</small>
      {error ? (
        <div className="papers-error" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
