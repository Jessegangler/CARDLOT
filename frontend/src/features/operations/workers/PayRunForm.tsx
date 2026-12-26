// Log a pay run (#434): the totals of the payroll company's report, typed or read from its file.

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
import { logPayRun, readPayRunFile, type ReadPayRun } from "./payRunsApi";

/** How the bank shows it. */
type Withdrawals = "two" | "one";

export function PayRunForm({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const save = useAction();
  const [paidOn, setPaidOn] = useState(todayLocal);
  const [gross, setGross] = useState("");
  const [heldBack, setHeldBack] = useState("");
  const [employerTax, setEmployerTax] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("bank");
  const [withdrawals, setWithdrawals] = useState<Withdrawals>("two");
  const [taxesOn, setTaxesOn] = useState("");
  const [paydays, setPaydays] = useState<ReadPayRun[]>([]);
  // Left empty isn't zero: the file may not have said it.
  const typed = (text: string) => (text.trim() ? parseDollarsToCents(text) : null);
  const cents = {
    gross_cents: typed(gross),
    held_back_cents: typed(heldBack),
    employer_tax_cents: typed(employerTax),
  };
  const { gross_cents, held_back_cents, employer_tax_cents } = cents;
  const isComplete = gross_cents !== null && held_back_cents !== null && employer_tax_cents !== null;

  const fillIn = (read: ReadPayRun) => {
    if (read.paid_on) setPaidOn(read.paid_on);
    setGross(formatCents(read.gross_cents));
    setHeldBack(formatCents(read.held_back_cents));
    setEmployerTax(read.employer_tax_cents === null ? "" : formatCents(read.employer_tax_cents));
  };
  const read = (file: File) =>
    save.run(async () => {
      const found = await readPayRunFile(file);
      setPaydays(found);
      fillIn(found[0]);
    });
  const send = async () => {
    if (!isComplete) return;
    await logPayRun({
      gross_cents,
      held_back_cents,
      employer_tax_cents,
      paid_on: paidOn,
      taxes_on: withdrawals === "two" && taxesOn ? taxesOn : null,
      payment_method: method,
      one_withdrawal: withdrawals === "one",
      post_now: can("post"),
    });
  };
  const amounts = [
    ["Gross pay, everyone together *", gross, setGross],
    ["Held back: taxes and more *", heldBack, setHeldBack],
    ["Employer's taxes, on top *", employerTax, setEmployerTax],
  ] as const;
  return (
    <form
      className="card"
      onSubmit={(event) => {
        event.preventDefault();
        void save.run(send, onSaved);
      }}
    >
      <b>New pay run</b>
      <label className="workers-file">
        <span className="workers-note">
          Fill it in from the payroll company&apos;s CSV or Excel file. The file isn&apos;t kept.
        </span>
        <input
          type="file"
          accept=".csv,.xlsx"
          aria-label="The payroll company's file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void read(file);
            event.target.value = "";
          }}
        />
      </label>
      {paydays.length > 1 ? (
        <label>
          <span className="lbl">The file has {paydays.length} paydays. Which one is this?</span>
          <select
            className="in"
            defaultValue={0}
            key={paydays[0].paid_on}
            onChange={(event) => fillIn(paydays[Number(event.target.value)])}
          >
            {paydays.map((each, place) => (
              <option key={each.paid_on} value={place}>
                {each.paid_on}: {formatCents(each.gross_cents)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="purchase-grid">
        <label>
          <span className="lbl">Payday *</span>
          <input
            className="in"
            type="date"
            value={paidOn}
            required
            onChange={(event) => setPaidOn(event.target.value)}
          />
        </label>
        {amounts.map(([label, value, set]) => (
          <label key={label}>
            <span className="lbl">{label}</span>
            <input
              className="in"
              value={value}
              onChange={(event) => set(event.target.value)}
              placeholder="$0.00"
              inputMode="decimal"
            />
          </label>
        ))}
        <label>
          <span className="lbl">Paid from *</span>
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
        <label>
          <span className="lbl">The bank shows *</span>
          <select
            className="in"
            value={withdrawals}
            onChange={(event) => setWithdrawals(event.target.value as Withdrawals)}
          >
            <option value="two">The net pay and the taxes apart</option>
            <option value="one">One amount for both</option>
          </select>
        </label>
        {withdrawals === "two" ? (
          <label>
            <span className="lbl">Taxes taken on, if another day</span>
            <input className="in" type="date" value={taxesOn} onChange={(event) => setTaxesOn(event.target.value)} />
          </label>
        ) : null}
      </div>
      {isComplete ? (
        <div>
          Net pay <b>{formatCents(gross_cents - held_back_cents)}</b>, taxes{" "}
          <b>{formatCents(held_back_cents + employer_tax_cents)}</b>. Look if the report says the same.
        </div>
      ) : null}
      {save.error ? (
        <div role="alert" className="purchase-error">
          {save.error}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button type="button" className="btn2" onClick={onClose}>
          Cancel
        </button>
        <button className="btn" disabled={save.busy || !isComplete}>
          {save.busy ? "One moment…" : "Save the pay run"}
        </button>
      </div>
    </form>
  );
}
