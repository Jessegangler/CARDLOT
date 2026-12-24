// What the partners put in so far, each with Change and Undo. A posted one is only Jesse's to change.

import { useState } from "react";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import {
  PARTNER_LABELS,
  formatCents,
  parseDollarsToCents,
  type PartnerName,
} from "../../inventory/purchase/purchaseLogic";
import { changeContribution, loadContributions, undoContribution, type Contribution } from "./partnerMoneyApi";
import { CONTRIBUTION_TYPES, LONGEST_NOTE, PARTNER_ORDER } from "./partnerMoneyLogic";

export function PutInList({ isApprover }: { isApprover: boolean }) {
  const list = useLoad(loadContributions);
  const [changing, setChanging] = useState<number | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const undo = useAction();
  const problem = list.error || undo.error;
  const done = () => {
    setChanging(null);
    setAsking(null);
    list.reload();
  };
  if (!problem && !list.data?.length) return null;
  return (
    <section>
      <div className="lbl">Put in so far</div>
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      <div className="wide-table">
        <table className="purchase-lines">
          <tbody>
            {(list.data ?? []).map((row) =>
              changing === row.entry_id ? (
                <tr key={row.entry_id}>
                  <td colSpan={5}>
                    <ChangeForm row={row} onSaved={done} onClose={() => setChanging(null)} />
                  </td>
                </tr>
              ) : (
                <tr key={row.entry_id}>
                  <td className="memo">{row.entry_date}</td>
                  <td>
                    {PARTNER_LABELS[row.partner]}
                    {row.status === "draft" ? <span className="chip">Draft for the approver</span> : null}
                  </td>
                  <td>
                    {typeLabel(row.contribution_type)}: {row.how_valued}
                  </td>
                  <td className="amount">{formatCents(row.value_cents)}</td>
                  <td className="amount">
                    {!isApprover && row.status !== "draft" ? null : asking === row.entry_id ? (
                      <>
                        <button
                          className="btn"
                          disabled={undo.busy}
                          onClick={() => undo.run(() => undoContribution(row.entry_id), done)}
                        >
                          Yes, undo
                        </button>{" "}
                        <button className="btn2" onClick={() => setAsking(null)}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="btn2"
                          aria-label={`Change ${describe(row)}`}
                          onClick={() => setChanging(row.entry_id)}
                        >
                          Change
                        </button>{" "}
                        <button
                          className="btn2"
                          aria-label={`Undo ${describe(row)}`}
                          onClick={() => setAsking(row.entry_id)}
                        >
                          Undo
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function typeLabel(type: string): string {
  return CONTRIBUTION_TYPES.find((each) => each.value === type)?.label ?? type;
}

function describe(row: Contribution): string {
  return `${PARTNER_LABELS[row.partner]}'s ${formatCents(row.value_cents)}`;
}

function ChangeForm({ row, onSaved, onClose }: { row: Contribution; onSaved: () => void; onClose: () => void }) {
  const [partner, setPartner] = useState(row.partner);
  const [type, setType] = useState(row.contribution_type);
  const [date, setDate] = useState(row.entry_date);
  const [amount, setAmount] = useState((row.value_cents / 100).toFixed(2));
  const [note, setNote] = useState(row.how_valued);
  const { busy, error, run } = useAction();
  const cents = parseDollarsToCents(amount) ?? 0;
  const save = () =>
    run(
      () =>
        changeContribution(row.entry_id, {
          entry_date: date,
          partner,
          contribution_type: type,
          value_cents: cents,
          how_valued: note.trim(),
        }),
      onSaved,
    );
  return (
    <>
      <div className="purchase-grid">
        <label>
          <span className="lbl">Who put it in</span>
          <select className="in" value={partner} onChange={(e) => setPartner(e.target.value as PartnerName)}>
            {PARTNER_ORDER.map((name) => (
              <option key={name} value={name}>
                {PARTNER_LABELS[name]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="lbl">What it was</span>
          <select
            className="in"
            value={type}
            onChange={(e) => setType(e.target.value as Contribution["contribution_type"])}
          >
            {CONTRIBUTION_TYPES.filter((each) => each.value !== "cards").map((each) => (
              <option key={each.value} value={each.value}>
                {each.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="lbl">On</span>
          <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          <span className="lbl">How much</span>
          <input className="in" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          <span className="lbl">Note</span>
          <input className="in" value={note} maxLength={LONGEST_NOTE} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button className="btn2" onClick={onClose}>
          Keep as it was
        </button>
        <button className="btn" disabled={cents <= 0 || !date || !note.trim() || busy} onClick={save}>
          {busy ? "Saving…" : "Save the changes"}
        </button>
      </div>
    </>
  );
}
