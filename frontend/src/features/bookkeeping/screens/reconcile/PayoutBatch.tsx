/**
 * Several payouts at once: drop the CSV files, see each payout beside the deposit it belongs to with the entries
 * it will post, and OK them together. Anything uncertain waits here without holding up the rest. For a
 * Whatnot payout, drop the Ledger together with its weekly reports.
 */

import { Fragment, useState } from "react";
import { uses } from "../../../../lib/features";
import { booksApi, type BatchResult, type BatchReview } from "../../api";
import { money, shortDate } from "../../format";
import { ErrorNote } from "../../ui";
import { useAction } from "../../useLoad";
import { JournalLines } from "../journals/JournalDetail";
import {
  approvals,
  canApprove,
  costOfGoods,
  depositOf,
  NO_CHOICES,
  sharedDeposits,
  type BatchChoices,
} from "./batchView";

const STATUS_LABELS: Record<BatchReview["status"], string> = {
  ready: "Ready",
  pick_deposit: "Pick the deposit",
  needs_a_look: "Needs a look",
  blocked: "Waiting",
};

const COLUMN_COUNT = 6;

interface PayoutBatchProps {
  /** Something was booked, so the statement lines need to load again. */
  onBooked: () => void;
  onOpenPayout: (payoutId: number) => void;
}

export function PayoutBatch({ onBooked, onOpenPayout }: PayoutBatchProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<BatchReview[] | null>(null);
  const [choices, setChoices] = useState<BatchChoices>(NO_CHOICES);
  const [results, setResults] = useState<BatchResult[] | null>(null);
  const action = useAction();

  function review(dropped: File[]) {
    if (!dropped.length) return;
    setResults(null);
    void action.run(async () => {
      setRows(await booksApi.reviewPayoutBatch(dropped));
      setFiles(dropped);
      setChoices(NO_CHOICES);
    });
  }

  const chosen = approvals(rows ?? [], choices);
  const shared = sharedDeposits(chosen);

  function approve() {
    void action.run(async () => {
      setResults(await booksApi.approvePayoutBatch(files, chosen));
      setRows(null);
      onBooked();
    });
  }

  return (
    <div className="recBatch">
      {rows === null ? (
        <PayoutDropZone busy={action.busy} onFiles={review} />
      ) : (
        <>
          <b>Review your payouts</b>
          <table className="bkTable">
            <thead>
              <tr>
                <th className="bkTick" aria-label="Approve"></th>
                <th>Payout</th>
                <th className="num">Amount</th>
                <th className="num">Cost of goods</th>
                <th>Bank deposit</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <ReviewRow key={index} row={row} choices={choices} onChoose={setChoices} />
              ))}
            </tbody>
          </table>
          {shared.length ? <ErrorNote text={`Payouts ${shared.join(" and ")} have the same deposit picked.`} /> : null}
          <div className="bkRow recBatchFoot">
            <button className="btn2" disabled={action.busy} onClick={() => setRows(null)}>
              Cancel
            </button>
            <button
              className="btn"
              disabled={action.busy || chosen.length === 0 || shared.length > 0}
              onClick={approve}
            >
              {action.busy ? "Booking…" : `OK ${chosen.length} ${chosen.length === 1 ? "payout" : "payouts"}`}
            </button>
          </div>
        </>
      )}
      <ErrorNote text={action.error} />
      {results ? <BatchResults results={results} onOpenPayout={onOpenPayout} /> : null}
    </div>
  );
}

function PayoutDropZone({ busy, onFiles }: { busy: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label
      className="bkDrop"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy) onFiles([...e.dataTransfer.files]);
      }}
    >
      <b>{busy ? "Reading the payouts…" : "Drop your payout files here, one or several at once"}</b>
      <span className="bkMuted">Each one finds its deposit and fills in its cost of goods. You OK them together.</span>
      {uses("whatnot") ? (
        <span className="bkMuted">
          Whatnot: drop the Ledger and the Weekly Orders Reports of the same weeks together.
        </span>
      ) : null}
      <input
        type="file"
        hidden
        multiple
        accept=".csv"
        aria-label="Payout files"
        disabled={busy}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </label>
  );
}

function ReviewRow({
  row,
  choices,
  onChoose,
}: {
  row: BatchReview;
  choices: BatchChoices;
  onChoose: (choices: BatchChoices) => void;
}) {
  const [open, setOpen] = useState(false);
  const approvable = canApprove(row, choices);
  const title = row.payout_ref || row.file_name;

  function toggle() {
    const unticked = new Set(choices.unticked);
    if (!unticked.delete(row.payout_ref)) unticked.add(row.payout_ref);
    onChoose({ ...choices, unticked });
  }

  return (
    <Fragment>
      <tr>
        <td className="bkTick">
          <input
            type="checkbox"
            aria-label={`Approve ${title}`}
            checked={approvable && !choices.unticked.has(row.payout_ref)}
            disabled={!approvable}
            onChange={toggle}
          />
        </td>
        <td>
          {row.entries.length ? (
            <button className="acctLink" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span aria-hidden="true">{open ? "▾" : "▸"}</span> {title}
            </button>
          ) : (
            title
          )}
          <div className="bkMuted">{row.payout_date ? shortDate(row.payout_date) : ""}</div>
        </td>
        <td className="num">{money(row.net_cents)}</td>
        <td className="num">{money(costOfGoods(row.entries))}</td>
        <td>
          <DepositCell
            row={row}
            lineId={depositOf(row, choices)}
            onPick={(lineId) => onChoose({ ...choices, picked: withPick(choices.picked, row.payout_ref, lineId) })}
          />
        </td>
        <td>
          <span className={`acctStatus recBatch-${row.status}`}>{STATUS_LABELS[row.status]}</span>
          {row.reason ? <div className="bkMuted">{row.reason}</div> : null}
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={COLUMN_COUNT} className="jrnOpen">
            <div className="jrnDetail">
              {row.entries.map((entry) => (
                <div key={entry.reference}>
                  <b>{entry.reference}</b>
                  <JournalLines journal={entry} />
                </div>
              ))}
            </div>
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}

function DepositCell({
  row,
  lineId,
  onPick,
}: {
  row: BatchReview;
  lineId: number | null;
  onPick: (lineId: number | null) => void;
}) {
  const describe = (deposit: BatchReview["deposits"][number]) =>
    `${shortDate(deposit.line_date)} · ${deposit.description}`;
  if (row.status === "pick_deposit") {
    return (
      <select
        className="in"
        aria-label={`Deposit for ${row.payout_ref}`}
        value={lineId ?? ""}
        onChange={(e) => onPick(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">Pick the deposit…</option>
        {row.deposits.map((deposit) => (
          <option key={deposit.id} value={deposit.id}>
            {describe(deposit)}
          </option>
        ))}
      </select>
    );
  }
  const deposit = row.deposits.find((item) => item.id === lineId);
  return <>{deposit ? describe(deposit) : ""}</>;
}

function BatchResults({ results, onOpenPayout }: { results: BatchResult[]; onOpenPayout: (id: number) => void }) {
  const done = results.filter((result) => result.reconciled);
  return (
    <div role="status">
      {done.length ? (
        <p className="bkOk">
          {done.length} {done.length === 1 ? "payout" : "payouts"} booked and reconciled, cost of goods included.
        </p>
      ) : null}
      {results
        .filter((result) => !result.reconciled)
        .map((result) => (
          <div key={result.payout_ref} className="acctWarn">
            Payout {result.payout_ref}:{" "}
            {result.payout_id === null ? (
              result.problem
            ) : (
              <>
                saved in Payouts.{" "}
                <button className="acctLink" onClick={() => onOpenPayout(result.payout_id as number)}>
                  Fix it there
                </button>
                , then come back and OK its deposit.
              </>
            )}
          </div>
        ))}
    </div>
  );
}

function withPick(picked: Record<string, number>, payoutRef: string, lineId: number | null): Record<string, number> {
  const next = { ...picked };
  if (lineId === null) delete next[payoutRef];
  else next[payoutRef] = lineId;
  return next;
}
