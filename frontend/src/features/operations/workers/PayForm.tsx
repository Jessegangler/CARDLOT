// Log what a contractor was paid (#434). It books an expense under "Paid help".

import { useState } from "react";
import { firstPick } from "../../../lib/owners";
import { isCreditCard } from "../../../lib/moneyAccounts";
import { can } from "../../../lib/whoIsIn";
import { useAction } from "../../bookkeeping/useLoad";
import { WhichOwner } from "../../inventory/purchase/WhichOwner";
import {
  parseDollarsToCents,
  waysToPay,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../../inventory/purchase/purchaseLogic";
import { todayLocal } from "../../performance/dateRange";
import { payContractor, type Worker } from "./workersApi";

/** These companies report what a contractor got through them. A credit card's does too. */
const REPORT_IT = ["paypal", "venmo"];

export function PayForm({ worker, onSaved, onClose }: { worker: Worker; onSaved: () => void; onClose: () => void }) {
  const pay = useAction();
  const [paidOn, setPaidOn] = useState(todayLocal);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("bank");
  const [owner, setOwner] = useState(firstPick);
  const [choice, setChoice] = useState<PersonalPaymentChoice>("pay_back");
  const [whatFor, setWhatFor] = useState("");
  /** Null until somebody ticks or unticks it: then it goes by how it was paid. */
  const [ticked, setTicked] = useState<boolean | null>(null);
  const reportedByOthers = ticked ?? (REPORT_IT.includes(method) || isCreditCard(method));
  const cents = parseDollarsToCents(amount);
  const isPersonal = method === "partner_personal";

  const send = () =>
    payContractor(worker.id, {
      paid_on: paidOn,
      amount_cents: cents ?? 0,
      payment: { method, partner: isPersonal ? owner : null, personal_choice: isPersonal ? choice : null },
      what_for: whatFor.trim(),
      reported_by_others: reportedByOthers,
      post_now: can("post"),
    });
  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        void pay.run(send, onSaved);
      }}
    >
      <b>Paid to {worker.name}</b>
      <div className="purchase-grid">
        <label>
          <span className="lbl">Date *</span>
          <input
            className="in"
            type="date"
            value={paidOn}
            required
            onChange={(event) => setPaidOn(event.target.value)}
          />
        </label>
        <label>
          <span className="lbl">Amount *</span>
          <input
            className="in"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="$0.00"
            inputMode="decimal"
          />
        </label>
        <label>
          <span className="lbl">Paid with *</span>
          <select className="in" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
            {waysToPay().map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {isPersonal ? (
          <>
            <WhichOwner value={owner} onChange={setOwner} />
            <label>
              <span className="lbl">Pay back, or add to capital? *</span>
              <select
                className="in"
                value={choice ?? ""}
                onChange={(event) => setChoice(event.target.value as PersonalPaymentChoice)}
              >
                <option value="pay_back">Pay them back</option>
                <option value="add_to_capital">Add to their capital</option>
              </select>
            </label>
          </>
        ) : null}
        <label>
          <span className="lbl">What for</span>
          <input
            className="in"
            value={whatFor}
            maxLength={80}
            onChange={(event) => setWhatFor(event.target.value)}
            placeholder="Photos, a booth helper"
          />
        </label>
      </div>
      <label>
        <input type="checkbox" checked={reportedByOthers} onChange={(event) => setTicked(event.target.checked)} /> Paid
        by card, PayPal or Venmo, so that company reports it and it doesn&apos;t count for a 1099-NEC
      </label>
      {pay.error ? (
        <div role="alert" className="purchase-error">
          {pay.error}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button type="button" className="btn2" onClick={onClose}>
          Cancel
        </button>
        <button className="btn" disabled={pay.busy || !cents}>
          {pay.busy ? "Saving…" : "Save the payment"}
        </button>
      </div>
    </form>
  );
}
