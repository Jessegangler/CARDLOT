// The place to drop a statement on the Connections page (#440, #463). What it brings in waits in Reconcile.

import { goTo, RECONCILE } from "../../lib/goTo";
import type { Account } from "../bookkeeping/api";
import { STATEMENT_FILES, useStatementImport } from "../bookkeeping/screens/statement/useStatementImport";
import { ErrorNote } from "../bookkeeping/ui";

export function DropBox({ account, reload }: { account: Account; reload: () => void }) {
  const statement = useStatementImport(reload);
  const take = (files: FileList | null) => statement.start(Array.from(files ?? []), account);
  return (
    <>
      <label
        className="file-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (!statement.busy) take(event.dataTransfer.files);
        }}
      >
        {statement.busy ? "Reading…" : "Drop the file here, or press to choose it"}
        <input
          type="file"
          multiple
          accept={STATEMENT_FILES}
          disabled={statement.busy}
          onChange={(event) => {
            take(event.target.files);
            event.target.value = "";
          }}
        />
      </label>
      <ErrorNote text={statement.error} />
      <div role="status">
        {statement.done.map((file) => (
          <p key={file.fileName}>✓ {file.text}</p>
        ))}
        {statement.done.length ? (
          <button className="btn" onClick={() => goTo(RECONCILE)}>
            See them in Reconcile
          </button>
        ) : null}
      </div>
      {statement.dialog}
    </>
  );
}
