import { useState } from "react";
import { booksApi } from "../api";
import { money, shortDate, todayIso } from "../format";
import { Card, ErrorNote, LoadState, StatusPill } from "../ui";
import { useAction, useLoad } from "../useLoad";

/** Entries that came over from another program are read-only. */
const HISTORY_SOURCES = ["xero_history", "quickbooks_history"];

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
  const [pickedDate, setReversalDate] = useState("");
  const done = () => {
    entry.reload();
    onChanged();
  };
  const e = entry.data;
  // Never before the entry itself: the server refuses that.
  const reversalDate = pickedDate || (e && e.entry_date > todayIso() ? e.entry_date : todayIso());
  const canReverse =
    e && isApprover && !HISTORY_SOURCES.includes(e.source) && !e.reversed_by_entry_id && !e.reverses_entry_id;

  return (
    <Card title={e ? `${e.reference}` : "Entry"} aside={e ? `#${e.id} · ${e.source}` : undefined}>
      <LoadState loading={entry.loading} error={entry.error} empty={!e}>
        {e ? (
          <>
            <div className="bkRow" style={{ margin: "6px 0" }}>
              <span>{shortDate(e.entry_date)}</span>
              <StatusPill status={e.status} />
              {e.reverses_entry_id ? <span className="bkMuted">reverses #{e.reverses_entry_id}</span> : null}
              {e.reversed_by_entry_id ? <span className="bkMuted">reversed by #{e.reversed_by_entry_id}</span> : null}
            </div>
            <table className="bkTable bkStack">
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
                    <td className="bkStackName">
                      {line.account_code} {line.account_name}
                    </td>
                    <td>{line.description}</td>
                    <td className="num" data-label="Debit">
                      {line.debit_cents ? money(line.debit_cents) : ""}
                    </td>
                    <td className="num" data-label="Credit">
                      {line.credit_cents ? money(line.credit_cents) : ""}
                    </td>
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
              {e.status === "draft" && !isApprover ? <span className="bkMuted">The approver posts drafts.</span> : null}
            </div>
          </>
        ) : null}
      </LoadState>
    </Card>
  );
}
