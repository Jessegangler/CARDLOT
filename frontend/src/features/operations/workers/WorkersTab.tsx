// Operations › Workers (#434): who works for the business, what contractors were paid in a year, and who may need a
// 1099-NEC. It is off until the owner turns it on under Settings › My business › What we use.

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import "../../inventory/inventory.css";
import "./workers.css";
import { formatCents } from "../../inventory/purchase/purchaseLogic";
import { Commissions } from "./Commissions";
import { PayBackForm } from "./PayBackForm";
import { PayForm } from "./PayForm";
import { PayRuns } from "./PayRuns";
import { WorkerForm } from "./WorkerForm";
import {
  loadWorkerNames,
  loadWorkers,
  removeWorker,
  undoPayment,
  type ContractorPayment,
  type ContractorYear,
  type Worker,
} from "./workersApi";

type What = "form" | "pay" | "payBack";

/** What is open under a worker, or for a new one. */
type Opened = { worker?: Worker; what: What } | null;

export function WorkersTab({ say }: { say: (text: string) => void }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const list = useLoad(() => loadWorkers(year), String(year));
  const [opened, setOpened] = useState<Opened>(null);
  const change = useAction();
  const [changes, setChanges] = useState(0);
  const mayChange = can("keep_books");
  const problem = list.error || change.error;
  const data = list.data;
  const saved = (text: string) => {
    setOpened(null);
    say(text);
    list.reload();
    setChanges(changes + 1);
    // The forms that ask who drove or paid list the workers too.
    void loadWorkerNames().catch(() => undefined);
  };
  const close = () => setOpened(null);

  return (
    <section className="workers">
      <div className="workers-row">
        <button className="btn2" aria-label="The year before" onClick={() => setYear(year - 1)}>
          ‹
        </button>
        <b>{year}</b>
        <button className="btn2" aria-label="The year after" onClick={() => setYear(year + 1)}>
          ›
        </button>
        {mayChange ? (
          <button className="btn" onClick={() => setOpened({ what: "form" })}>
            + New worker
          </button>
        ) : null}
      </div>
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      {opened && !opened.worker ? (
        <WorkerForm year={year} onSaved={() => saved("The worker is on the list.")} onClose={close} />
      ) : null}
      {data?.workers.length === 0 ? <div className="workers-note">Nobody is on the list yet.</div> : null}
      {(data?.workers ?? []).map((worker) => (
        <WorkerCard
          key={worker.id}
          worker={worker}
          inYear={data?.contractors.find((each) => each.worker_id === worker.id)}
          year={year}
          owedCents={data?.owed[worker.id] ?? 0}
          opened={opened?.worker?.id === worker.id ? opened.what : null}
          mayChange={mayChange}
          busy={change.busy}
          open={(what) => setOpened({ worker, what })}
          close={close}
          saved={saved}
          remove={() =>
            void change.run(
              () => removeWorker(worker.id),
              () => saved(`${worker.name} is off the list.`),
            )
          }
          undo={(payment) =>
            void change.run(
              () => undoPayment(payment.id),
              () => saved("The payment is taken back."),
            )
          }
        />
      ))}
      <Commissions version={changes} />
      {data ? (
        <PayRuns year={year} hasEmployees={data.workers.some((worker) => worker.kind === "employee")} say={say} />
      ) : null}
      {data?.contractors.length ? (
        <div className="workers-note">
          A contractor paid {formatCents(data.limit_cents)} or more from January to December gets a 1099-NEC by January
          31, and so does the IRS. What a card company, PayPal or Venmo reports isn&apos;t counted, and a corporation
          usually gets none.{" "}
          {data.limit_checked ? "" : "This is the limit of an earlier year: look at irs.gov, it can change each year. "}
          CARDLOT sends nothing. The list is in the year-end package for your accountant.
        </div>
      ) : null}
    </section>
  );
}

interface WorkerCardProps {
  worker: Worker;
  inYear?: ContractorYear;
  year: number;
  /** For what they paid or drove themselves. */
  owedCents: number;
  opened: What | null;
  mayChange: boolean;
  busy: boolean;
  open: (what: What) => void;
  close: () => void;
  saved: (text: string) => void;
  remove: () => void;
  undo: (payment: ContractorPayment) => void;
}

function WorkerCard(props: WorkerCardProps) {
  const { worker, inYear, year, owedCents, opened, mayChange, busy } = props;
  const isContractor = worker.kind === "contractor";
  return (
    <article className="card workers-box" aria-label={worker.name}>
      <div className="workers-row">
        <b>{worker.name}</b>
        <span className="chip">{isContractor ? "Contractor" : "Employee"}</span>
        {worker.ended_on ? <span className="chip">Until {worker.ended_on}</span> : null}
        {inYear?.needs_1099 ? <span className="chip">1099-NEC for {year}</span> : null}
        {isContractor && !worker.w9_on ? <span className="chip">No W-9 yet</span> : null}
      </div>
      {inYear ? (
        <div>
          Paid in {year}: <b>{formatCents(inYear.total_cents)}</b>
          {inYear.reported_by_others_cents
            ? `, of it ${formatCents(inYear.reported_by_others_cents)} by card, PayPal or Venmo`
            : ""}
        </div>
      ) : null}
      {owedCents ? (
        <div>
          Owed to them for expenses and drives: <b>{formatCents(owedCents)}</b>
        </div>
      ) : null}
      {inYear?.payments.length ? (
        <div className="wide-table">
          <table className="purchase-lines">
            <tbody>
              {inYear.payments.map((payment) => (
                <Payment key={payment.id} payment={payment} mayUndo={mayChange} busy={busy} undo={props.undo} />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {opened === "form" ? (
        <WorkerForm worker={worker} year={year} onSaved={() => props.saved("Saved.")} onClose={props.close} />
      ) : opened === "pay" ? (
        <PayForm worker={worker} onSaved={() => props.saved("The payment is saved.")} onClose={props.close} />
      ) : opened === "payBack" ? (
        <PayBackForm
          worker={worker}
          owedCents={owedCents}
          onSaved={() => props.saved("They are paid back.")}
          onClose={props.close}
        />
      ) : mayChange ? (
        <div className="workers-row">
          {owedCents > 0 ? (
            <button className="btn" onClick={() => props.open("payBack")}>
              Pay back
            </button>
          ) : null}
          {isContractor ? (
            <button className="btn" onClick={() => props.open("pay")}>
              Log a payment
            </button>
          ) : null}
          <button className="btn2" aria-label={`Change ${worker.name}`} onClick={() => props.open("form")}>
            Change
          </button>
          <button className="btn2" aria-label={`Take ${worker.name} off`} disabled={busy} onClick={props.remove}>
            Take off
          </button>
        </div>
      ) : null}
    </article>
  );
}

interface PaymentProps {
  payment: ContractorPayment;
  mayUndo: boolean;
  busy: boolean;
  undo: (payment: ContractorPayment) => void;
}

function Payment({ payment, mayUndo, busy, undo }: PaymentProps) {
  const [asking, setAsking] = useState(false);
  return (
    <tr>
      <td className="memo">{payment.paid_on}</td>
      <td>
        {payment.what_for || "No note"} · {payment.paid_with}
        {payment.waits ? <span className="chip">Draft for the approver</span> : null}
        {payment.reported_by_others ? <span className="chip">They report it</span> : null}
      </td>
      <td className="amount">{formatCents(payment.cents)}</td>
      <td className="amount">
        {!mayUndo ? null : asking ? (
          <>
            <button className="btn" disabled={busy} onClick={() => undo(payment)}>
              Yes, undo
            </button>{" "}
            <button className="btn2" onClick={() => setAsking(false)}>
              Keep
            </button>
          </>
        ) : (
          <button className="btn2" aria-label={`Undo ${formatCents(payment.cents)}`} onClick={() => setAsking(true)}>
            Undo
          </button>
        )}
      </td>
    </tr>
  );
}
