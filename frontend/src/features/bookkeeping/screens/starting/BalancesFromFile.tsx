/** Starting balances from a file: pick it, check where each account goes, and save once both sides agree. */

import { useState } from "react";
import { booksApi, type BalancePreview, type StartInput } from "../../api";
import { accountLabel, money, shortDate } from "../../format";
import { ErrorNote } from "../../ui";
import { useAction } from "../../useLoad";
import {
  accountTarget,
  hasProfitSoFar,
  linesFromFile,
  newTarget,
  rowFromFile,
  signedCents,
  totals,
  type Chart,
  type Row,
} from "./startLogic";

export interface FormProps {
  chart: Chart;
  /** The day the balances are of, or "" while no first day is picked. */
  balanceDate: string;
  busy: boolean;
  onSave: (input: Omit<StartInput, "balance_date">) => void;
}

export function BalancesFromFile({
  chart,
  balanceDate,
  busy,
  onSave,
  onDate,
}: FormProps & { onDate: (asOf: string) => void }) {
  const [preview, setPreview] = useState<BalancePreview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [restToOwners, setRestToOwners] = useState(false);
  const reading = useAction();

  function read(file: File | undefined) {
    setPreview(null);
    setRestToOwners(false);
    if (!file) return;
    reading.run(async () => {
      const found = await booksApi.previewStartingBalances(file);
      setPreview(found);
      setRows(found.rows.map(rowFromFile));
      if (found.as_of) onDate(found.as_of);
    });
  }

  function change(index: number, changes: Partial<Row>) {
    setRows(rows.map((row, place) => (place === index ? { ...row, ...changes } : row)));
  }

  const lines = linesFromFile(rows, chart);
  const { debits, credits, difference } = totals(lines);
  const undecided = rows.filter((row) => !row.target).length;
  // A trial balance always agrees by itself. A list somebody typed often leaves out the owners' own money.
  const mayLeaveRest = rows.some((row) => !row.side_known);
  const agrees = difference === 0 || (mayLeaveRest && restToOwners);
  return (
    <>
      <label className="recField">
        <span>The file</span>
        <input type="file" accept=".xlsx,.csv,.tsv,.txt" onChange={(e) => read(e.target.files?.[0])} />
      </label>
      {reading.busy ? <p className="bkMuted">Reading…</p> : null}
      <ErrorNote text={reading.error} />
      {preview ? (
        <>
          {preview.warnings.map((warning) => (
            <p key={warning} className="acctWarn">
              {warning}
            </p>
          ))}
          {preview.as_of && preview.as_of !== balanceDate ? (
            <p className="acctWarn">
              The file has the balances of {shortDate(preview.as_of)}, but your first day needs those of{" "}
              {shortDate(balanceDate)}.
            </p>
          ) : null}
          <h3 className="startHeading">Is this right?</h3>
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
                  <FileRow key={row.row} row={row} chart={chart} onChange={(changes) => change(index, changes)} />
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th>Total</th>
                  <th className="num">{money(debits)}</th>
                  <th className="num">{money(credits)}</th>
                  <th />
                </tr>
              </tfoot>
            </table>
          </div>
          {hasProfitSoFar(rows, chart) ? (
            <p className="bkMuted">
              Income and costs from before you start stay part of the year&apos;s profit. They show as one amount on{" "}
              {shortDate(balanceDate)}, not month by month.
            </p>
          ) : null}
          {undecided ? (
            <p className="acctWarn">
              Say where {undecided === 1 ? "1 account goes" : `${undecided} accounts go`}: CARDLOT isn&apos;t sure.
            </p>
          ) : difference !== 0 ? (
            <div className="acctWarn">
              The two sides are {money(Math.abs(difference))} apart. Is an account missing, or on the wrong side?
              {mayLeaveRest ? (
                <label className="startOwners">
                  <input type="checkbox" checked={restToOwners} onChange={(e) => setRestToOwners(e.target.checked)} />
                  The difference is the owners&apos; own money in the business
                </label>
              ) : null}
            </div>
          ) : null}
          <button
            className="btn startSave"
            disabled={busy || !balanceDate || undecided > 0 || !agrees}
            onClick={() => onSave({ lines, rest_to_owners: difference !== 0 && restToOwners })}
          >
            {busy ? "Saving…" : "Start my books with this"}
          </button>
        </>
      ) : null}
    </>
  );
}

/** An account of a file, and the menu for where it goes. */
export function FileRow({
  row,
  chart,
  onChange,
}: {
  row: Row;
  chart: Chart;
  onChange: (changes: Partial<Row>) => void;
}) {
  const signed = signedCents(row, chart);
  return (
    <tr>
      <td>
        {row.number ? `${row.number} ` : ""}
        {row.name}
      </td>
      <td className="num">{signed > 0 ? money(signed) : ""}</td>
      <td className="num">{signed < 0 ? money(-signed) : ""}</td>
      <td>
        <select
          className={row.target ? "in" : "in startUnsure"}
          aria-label={`Where ${row.name} goes`}
          value={row.target}
          onChange={(e) => onChange({ target: e.target.value, swapped: false })}
        >
          <option value="">Pick one…</option>
          <optgroup label={`Keep “${row.name}” as its own account`}>
            {Object.keys(chart.kindByType).map((type) => (
              <option key={type} value={newTarget(type)}>
                New: {type}
              </option>
            ))}
          </optgroup>
          <optgroup label="Put it in CARDLOT's account">
            {chart.accounts
              .filter((account) => account.active)
              .map((account) => (
                <option key={account.id} value={accountTarget(account.id)}>
                  {accountLabel(account)}
                </option>
              ))}
          </optgroup>
        </select>
        {row.side_known || !row.target ? null : (
          <button className="acctLink startSwap" onClick={() => onChange({ swapped: !row.swapped })}>
            Other side
          </button>
        )}
      </td>
    </tr>
  );
}
