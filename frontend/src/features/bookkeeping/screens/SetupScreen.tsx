/**
 * Bring your data over from Xero (B10 D, docs/GO_LIVE.md step 4): the go-live imports as numbered steps, in the
 * order they must run, each showing what is already in the app. Opened from the business-name menu.
 */

import { useState, type ReactNode } from "react";
import { booksApi, type UploadResult } from "../api";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";
import { ImportChartModal } from "./chart/ImportChartModal";
import { describeUpload } from "./describeUpload";

export function SetupScreen({ isApprover, go }: ScreenProps) {
  const status = useLoad(() => booksApi.setupStatus());
  const [importingChart, setImportingChart] = useState(false);
  const recommended = useAction();
  const s = status.data;

  return (
    <LoadState loading={status.loading} error={status.error} empty={!s}>
      {s ? (
        <div className="bkSetupSteps">
          <SetupStep
            number={1}
            title="Chart of accounts"
            found={s.accounts}
            noun="accounts"
            how="In Xero: Accounting › Chart of accounts › Export. New codes are added, changed ones updated. A new install starts with an empty chart."
          >
            {isApprover ? (
              <button className="btn" onClick={() => setImportingChart(true)}>
                Import the chart from Xero
              </button>
            ) : null}
            {isApprover && s.accounts === 0 ? (
              <button
                className="btn2"
                disabled={recommended.busy}
                onClick={() => recommended.run(() => booksApi.addRecommendedAccounts(false), status.reload)}
              >
                Use the recommended chart
              </button>
            ) : null}
            <button className="btn2" onClick={() => go("coa")}>
              Open the chart
            </button>
          </SetupStep>
          <ErrorNote text={recommended.error} />
          <SetupStep
            number={2}
            title="History: the Xero Journal Report"
            found={s.xero_history_entries}
            noun="journals from Xero"
            how="In Xero: Reporting › Journal Report, from the first day of the books to today, exported to Excel. Every journal comes in locked, as read-only history; ones already here are refused."
          >
            <UploadButton label="Upload the Journal Report (.xlsx)" accept=".xlsx" onDone={status.reload} />
          </SetupStep>
          <SetupStep
            number={3}
            title="Inventory sheet"
            found={s.cards}
            noun="cards"
            how="The Google Sheet, downloaded as Excel. It goes only into an empty inventory, and the result compares the unsold cards' cost with 1290 Card Inventory."
          >
            <UploadButton label="Upload the inventory sheet (.xlsx)" accept=".xlsx" onDone={status.reload} />
          </SetupStep>
          <SetupStep
            number={4}
            title="Bank statements"
            found={s.statement_lines}
            noun="statement lines"
            how="CSV statements for the months already in Xero, for the bank, PayPal and Venmo. Then match them in Reconcile."
          >
            <UploadButton label="Upload statement CSVs" accept=".csv" multiple onDone={status.reload} />
            <button className="btn2" onClick={() => go("reconcile")}>
              Open Reconcile
            </button>
          </SetupStep>
        </div>
      ) : null}
      {importingChart ? (
        <ImportChartModal
          onClose={() => setImportingChart(false)}
          onImported={() => {
            setImportingChart(false);
            status.reload();
          }}
        />
      ) : null}
    </LoadState>
  );
}

function SetupStep({
  number,
  title,
  found,
  noun,
  how,
  children,
}: {
  number: number;
  title: string;
  found: number;
  noun: string;
  how: string;
  children: ReactNode;
}) {
  const done = found > 0;
  return (
    <Card title={`${number}. ${title}`}>
      <div className={done ? "bkOk" : "bkMuted"}>
        {done ? `✓ ${found.toLocaleString("en-US")} ${noun} in the app` : `Not done yet: no ${noun}`}
      </div>
      <p className="bkMuted">{how}</p>
      <div className="bkRow">{children}</div>
    </Card>
  );
}

/** Sends the chosen files to the upload endpoint, which works out what each file is, and says what came in. */
function UploadButton({
  label,
  accept,
  multiple = false,
  onDone,
}: {
  label: string;
  accept: string;
  multiple?: boolean;
  onDone: () => void;
}) {
  const upload = useAction();
  const [results, setResults] = useState<UploadResult[]>([]);
  return (
    <div className="bkUpload">
      <label className="btn2 bkFileButton">
        {upload.busy ? "Importing…" : label}
        <input
          type="file"
          accept={accept}
          multiple={multiple}
          hidden
          disabled={upload.busy}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) upload.run(async () => setResults(await booksApi.upload(files)), onDone);
          }}
        />
      </label>
      <ErrorNote text={upload.error} />
      {results.map((result) => (
        <div key={result.file_name} className="bkMuted">
          <b>{result.file_name}</b>: {describeUpload(result)}
        </div>
      ))}
    </div>
  );
}
