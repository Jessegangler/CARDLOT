// Pay a worker back what they paid or drove themselves (#434). An owner is paid back under Partner money.

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction } from "../../bookkeeping/useLoad";
import {
  formatCents,
  parseDollarsToCents,
  waysToPay,
  type PaymentMethod,
} from "../../inventory/purchase/purchaseLogic";
import { todayLocal } from "../../performance/dateRange";
import { payBack, type Worker } from "./workersApi";

interface PayBackFormProps {
  worker: Worker;
  owedCents: number;
  onSaved: () => void;
  onClose: () => void;
}

export function PayBackForm({ worker, owedCents, onSaved, onClose }: PayBackFormProps) {
  const save = useAction();
  const [paidOn, setPaidOn] = useState(todayLocal);
  const [amount, setAmount] = useState(formatCents(owedCents));
  const [method, setMethod] = useState<PaymentMethod>("bank");
  const cents = parseDollarsToCents(amount);
  const send = () =>
    payBack(worker.id, {
      paid_on: paidOn,
      amount_cents: cents ?? 0,
      payment_method: method,
      post_now: can("post"),
    });
  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        void save.run(send, onSaved);
      }}
    >
      <b>Paid back to {worker.name}</b>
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
            inputMode="decimal"
          />
        </label>
        <label>
          <span className="lbl">Paid with *</span>
          <select className="in" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)}>
            {waysToPay()
              .filter(([key]) => key !== "partner_personal")
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      </div>
      {save.error ? (
        <div role="alert" className="purchase-error">
          {save.error}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button type="button" className="btn2" onClick={onClose}>
          Cancel
        </button>
        <button className="btn" disabled={save.busy || !cents}>
          {save.busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
