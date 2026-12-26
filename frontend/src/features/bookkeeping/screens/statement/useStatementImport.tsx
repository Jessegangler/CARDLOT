/**
 * Brings in statements for one account, from Bank accounts and from Imports and exports. PayPal, Venmo and the business
 * bank's own file go straight in, as they always have. Any other file is looked at first, one after the other (#432).
 */

import { useState, type ReactNode } from "react";
import { booksApi, type Account, type StatementPreview, type UploadResult } from "../../api";
import { useAction } from "../../useLoad";
import { describeUpload } from "../describeUpload";
import { StatementPreviewModal } from "./StatementPreviewModal";

export const STATEMENT_FILES = ".csv,.xlsx,.tsv,.txt";
const NO_ANSWERS = { columns: {} };

interface ToLookAt {
  file: File;
  account: Account;
  preview: StatementPreview;
}

export interface StatementImport {
  start: (files: File[], account: Account) => void;
  busy: boolean;
  error: string;
  /** What each file brought in. */
  done: { fileName: string; text: string }[];
  dialog: ReactNode;
}

export function useStatementImport(onImported: () => void): StatementImport {
  const [waiting, setWaiting] = useState<ToLookAt[]>([]);
  const [done, setDone] = useState<StatementImport["done"]>([]);
  const { busy, error, run } = useAction();

  function start(files: File[], account: Account) {
    setDone([]);
    void run(async () => {
      const toLookAt: ToLookAt[] = [];
      const known: File[] = [];
      for (const file of files) {
        const preview = await booksApi.previewStatement(file, account.id, NO_ANSWERS);
        if (preview.has_own_importer) known.push(file);
        else toLookAt.push({ file, account, preview });
      }
      if (known.length) {
        const results = await booksApi.upload(known, { kind: "bank_statement", accountName: account.name });
        setDone(results.map((result: UploadResult) => ({ fileName: result.file_name, text: describeUpload(result) })));
        onImported();
      }
      setWaiting(toLookAt);
    });
  }

  const next = () => setWaiting((all) => all.slice(1));
  const [first] = waiting;
  const dialog = first ? (
    <StatementPreviewModal
      // A new file starts without the answers of the last one.
      key={`${first.file.name} ${waiting.length}`}
      file={first.file}
      account={first.account}
      firstPreview={first.preview}
      onClose={next}
      onImported={(text) => {
        setDone((all) => [...all, { fileName: first.file.name, text }]);
        next();
        onImported();
      }}
    />
  ) : null;
  return { start, busy, error, done, dialog };
}
