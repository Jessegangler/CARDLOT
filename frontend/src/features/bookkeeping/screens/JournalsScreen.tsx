/** Journals (B0): drafts wait for Jesse to post; posted entries are reversed, never deleted. */

import { useState } from "react";
import { booksApi, type EntryStatus } from "../api";
import { money, shortDate, todayIso } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState, StatusPill } from "../ui";
import { useAction, useLoad } from "../useLoad";

const FILTERS: { value: EntryStatus | ""; label: string }[] = [
  { value: "draft", label: "Drafts" },
  { value: "posted", label: "Posted" },
  { value: "reconciled", label: "Reconciled" },
  { value: "locked", label: "Locked" },
  { value: "", label: "All" },
];

export function JournalsScreen({ isApprover }: ScreenProps) {
  const [status, setStatus] = useState<EntryStatus | "">("draft");
  const [openId, setOpenId] = useState<number | null>(null);
  const entries = useLoad(() => booksApi.entries(status || undefined), status);

  return (
    <div className="bkGrid" style={{ gridTemplateColumns: "minmax(380px, 1fr) minmax(380px, 1fr)" }}>
      <Card title="Entries" flow="B0">
        <div className="bkRow" style={{ margin: "8px 0" }}>
          {FILTERS.map((filter) => (
            <button
              key={filter.label}
              className={status === filter.value ? "acctTab acctTabOn" : "acctTab"}
              onClick={() => {
                setStatus(filter.value);
                setOpenId(null);
              }}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <LoadState
          loading={entries.loading}
          error={entries.error}
          empty={entries.data?.length === 0}
          emptyText="No entries."
        >
          <table className="bkTable">
            <tbody>
              {(entries.data ?? []).map((entry) => (
                <tr
                  key={entry.id}
                  onClick={() => setOpenId(entry.id)}
                  style={{ cursor: "pointer", background: entry.id === openId ? "var(--sel)" : undefined }}
                >
                  <td>{shortDate(entry.entry_date)}</td>
                  <td>{entry.reference}</td>
                  <td>
                    <StatusPill status={entry.status} />
                  </td>
                  <td className="num">{money(entry.total_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </LoadState>
      </Card>
      {openId === null ? null : (
        <EntryCard key={openId} entryId={openId} isApprover={isApprover} onChanged={entries.reload} />
      )}
    </div>
  );
}

/** One entry with its lines, and what the signed-in user may do with it. */
export function EntryCard({
  entryId,
  isApprover,
  onChanged,
}: {
  entryId: number;
  isApprover: boolean;
  onChanged: () => void;
}) {
  const entry = useLoad(() => booksApi.entry(entryId), String(entryId));
  const action = useAction();
  const [reversalDate, setReversalDate] = useState(todayIso());
  const done = () => {
    entry.reload();
    onChanged();
  };
  const e = entry.data;
  const canReverse = e && isApprover && e.source !== "xero_history" && !e.reversed_by_entry_id && !e.reverses_entry_id;

  return (
    <Card title={e ? `${e.reference}` : "Entry"} flow={e ? `#${e.id} · ${e.source}` : undefined}>
      <LoadState loading={entry.loading} error={entry.error} empty={!e}>
        {e ? (
          <>
            <div className="bkRow" style={{ margin: "6px 0" }}>
              <span>{shortDate(e.entry_date)}</span>
              <StatusPill status={e.status} />
              {e.reverses_entry_id ? <span className="bkMuted">reverses #{e.reverses_entry_id}</span> : null}
              {e.reversed_by_entry_id ? <span className="bkMuted">reversed by #{e.reversed_by_entry_id}</span> : null}
            </div>
            <table className="bkTable">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Description</th>
                  <th className="num">Debit</th>
                  <th className="num">Credit</th>
                </tr>
              </thead>
              <tbody>
                {e.lines.map((line) => (
                  <tr key={line.id}>
                    <td>
                      {line.account_code} {line.account_name}
                    </td>
                    <td>{line.description}</td>
                    <td className="num">{line.debit_cents ? money(line.debit_cents) : ""}</td>
                    <td className="num">{line.credit_cents ? money(line.credit_cents) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ErrorNote text={action.error} />
            <div className="bkRow" style={{ marginTop: "10px" }}>
              {e.status === "draft" && isApprover ? (
                <button
                  className="btn"
                  disabled={action.busy}
                  onClick={() => action.run(() => booksApi.postEntry(e.id), done)}
                >
                  Post
                </button>
              ) : null}
              {e.status === "draft" ? (
                <button
                  className="btn2"
                  disabled={action.busy}
                  onClick={() => action.run(() => booksApi.deleteDraft(e.id), onChanged)}
                >
                  Delete draft
                </button>
              ) : null}
              {e.status !== "draft" && canReverse ? (
                <>
                  <input
                    className="in"
                    type="date"
                    aria-label="Reversal date"
                    value={reversalDate}
                    onChange={(event) => setReversalDate(event.target.value)}
                    style={{ width: "auto" }}
                  />
                  <button
                    className="btn2"
                    disabled={action.busy}
                    onClick={() => action.run(() => booksApi.reverseEntry(e.id, reversalDate), done)}
                  >
                    Reverse
                  </button>
                </>
              ) : null}
              {e.status === "draft" && !isApprover ? <span className="bkMuted">Jesse posts drafts.</span> : null}
            </div>
          </>
        ) : null}
      </LoadState>
    </Card>
  );
}
