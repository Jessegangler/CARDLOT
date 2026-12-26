// The pay runs of a year (#434), as the payroll company worked them out. Only for a business with employees.

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { formatCents } from "../../inventory/purchase/purchaseLogic";
import { PayRunForm } from "./PayRunForm";
import { loadPayRuns, undoPayRun, type PayRun } from "./payRunsApi";

interface PayRunsProps {
  year: number;
  hasEmployees: boolean;
  say: (text: string) => void;
}

export function PayRuns({ year, hasEmployees, say }: PayRunsProps) {
  const list = useLoad(() => loadPayRuns(year), String(year));
  const [isAdding, setIsAdding] = useState(false);
  const undo = useAction();
  const mayChange = can("keep_books");
  const problem = list.error || undo.error;
  const runs = list.data?.runs ?? [];
  const total = list.data?.total;
  const saved = (text: string) => {
    setIsAdding(false);
    say(text);
    list.reload();
  };
  if (!hasEmployees && runs.length === 0 && !problem) return null;
  return (
    <section className="card workers-box" aria-label="Pay runs">
      <div className="workers-row">
        <b>Pay runs</b>
        {mayChange && !isAdding ? (
          <button className="btn" onClick={() => setIsAdding(true)}>
            + New pay run
          </button>
        ) : null}
      </div>
      <div className="workers-note">
        CARDLOT works out no payroll and pays nobody. Log what your payroll company worked out, so the books and the
        bank agree.
      </div>
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      {isAdding ? (
        <PayRunForm onSaved={() => saved("The pay run is saved.")} onClose={() => setIsAdding(false)} />
      ) : null}
      {runs.length && total ? (
        <div className="wide-table">
          <table className="purchase-lines">
            <thead>
              <tr>
                <th>Payday</th>
                <th className="amount">Gross pay</th>
                <th className="amount">Held back</th>
                <th className="amount">Net pay</th>
                <th className="amount">Employer&apos;s taxes</th>
                <th aria-label="Undo" />
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <Row
                  key={run.id}
                  run={run}
                  mayUndo={mayChange}
                  busy={undo.busy}
                  undo={() =>
                    void undo.run(
                      () => undoPayRun(run.id),
                      () => saved("The pay run is taken back."),
                    )
                  }
                />
              ))}
              <tr>
                <td>
                  <b>{year}</b>
                </td>
                <Amounts of={total} />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function Amounts({ of }: { of: Pick<PayRun, "gross_cents" | "held_back_cents" | "net_cents" | "employer_tax_cents"> }) {
  return [of.gross_cents, of.held_back_cents, of.net_cents, of.employer_tax_cents].map((cents, place) => (
    <td key={place} className="amount">
      {formatCents(cents)}
    </td>
  ));
}

function Row({ run, mayUndo, busy, undo }: { run: PayRun; mayUndo: boolean; busy: boolean; undo: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <tr>
      <td className="memo">
        {run.paid_on} {run.waits ? <span className="chip">Draft for the approver</span> : null}
        {run.half_reversed ? <span className="chip">Partly reversed in the books: undo the rest</span> : null}
      </td>
      <Amounts of={run} />
      <td className="amount">
        {!mayUndo ? null : asking ? (
          <>
            <button className="btn" disabled={busy} onClick={undo}>
              Yes, undo
            </button>{" "}
            <button className="btn2" onClick={() => setAsking(false)}>
              Keep
            </button>
          </>
        ) : (
          <button className="btn2" aria-label={`Undo the pay run of ${run.paid_on}`} onClick={() => setAsking(true)}>
            Undo
          </button>
        )}
      </td>
    </tr>
  );
}
