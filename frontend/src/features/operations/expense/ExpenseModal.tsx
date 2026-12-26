// Expense screen (flowchart page B6, section A: a business expense, with its receipt).
// Pick what it was for, the amount, any sales tax and what paid; take or pick a photo of the receipt.
// Save posts to POST /api/bookkeeping/events/expense as a Draft for Jesse.
// The receipt goes after the expense, to the new entry's id. If only the receipt fails, the expense is kept (saving
// again would book it twice) and the message says so.
// The vendor is typed as text, so `vendor_id` stays null.

import { useEffect, useMemo, useState } from "react";
import { currentWorkers, firstPerson, isWorker, OwnerWord } from "../../../lib/owners";
import { WhichOwner } from "../../inventory/purchase/WhichOwner";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { ApiError } from "../../../lib/apiClient";
import { attachReceipt } from "../../../lib/receiptsApi";
import { useEscapeToClose } from "../../../lib/useEscape";
import { useLoad } from "../../bookkeeping/useLoad";
import "../../inventory/inventory.css";
import {
  formatCents,
  type PaymentMethod,
  type PersonalPaymentChoice,
  waysToPay,
} from "../../inventory/purchase/purchaseLogic";
import { NameBox } from "../../inventory/suggest/FormBoxes";
import { buildExpenseRequest, postExpense } from "./expenseApi";
import { loadExpenseKinds } from "./expenseKindsApi";
import { buildExpensePreview, kindForAccount, type ExpenseStart } from "./expenseLogic";
import { costIsExpense } from "../documents/documentsApi";

/** Today's date on this device, as YYYY-MM-DD. */
function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function ExpenseModal({ v }: ViewProps) {
  useEscapeToClose(v.closeExpense);
  /** Filled in for a paper that was renewed (#234), or undefined. */
  const start: ExpenseStart | undefined = v.expenseStart ?? undefined;
  const [pickedCategory, setCategory] = useState<string | null>(null);
  const kinds = useLoad(loadExpenseKinds);
  const shownKinds = (kinds.data ?? []).filter((kind) => !kind.hidden);
  const category = pickedCategory ?? kindForAccount(shownKinds, start?.accountCode ?? "");
  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [amount, setAmount] = useState(start?.amount ?? "");
  const [salesTax, setSalesTax] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>(start ? "partner_personal" : "bank");
  const [partner, setPartner] = useState(() => firstPerson());
  const [personalChoice, setPersonalChoice] = useState<PersonalPaymentChoice>(null);
  const [note, setNote] = useState(start?.note ?? "");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Show the photo, and free it again when it changes or the screen closes.
  const receiptUrl = useMemo(
    () => (receipt && receipt.type.startsWith("image/") ? URL.createObjectURL(receipt) : null),
    [receipt],
  );
  useEffect(() => {
    if (!receiptUrl) return;
    return () => URL.revokeObjectURL(receiptUrl);
  }, [receiptUrl]);

  // A worker has no capital to add to: they are always paid back.
  const paidByWorker = payment === "partner_personal" && isWorker(partner);
  const input = {
    ...{ category, amount, salesTax, payment, partner, hasReceipt: receipt !== null },
    personalChoice: paidByWorker ? ("pay_back" as const) : personalChoice,
  };
  const preview = buildExpensePreview(input, shownKinds);

  const save = async () => {
    setSaving(true);
    setServerError(null);
    try {
      const response = await postExpense(buildExpenseRequest({ ...input, entryDate: date, vendor, note }));
      let receiptProblem: string | null = null;
      if (receipt) {
        try {
          await attachReceipt(response.entry.id, receipt);
        } catch (error) {
          receiptProblem = error instanceof ApiError ? error.message : "The receipt did not upload.";
        }
      }
      if (start) {
        try {
          await costIsExpense(start.documentId, response.entry.id);
        } catch (error) {
          const why = error instanceof ApiError ? error.message : "";
          receiptProblem = `The paper still waits for its payment. Press “Paid another way” there. ${why}`.trim();
        }
      }
      v.saveExpense(formatCents(preview.amountCents + preview.salesTaxCents), receiptProblem);
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  return (
    <Overlay label="New expense">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">New expense</h2>
          <button className="btn2" onClick={v.closeExpense} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="purchase-grid">
          <label>
            <span className="lbl">What was it for? *</span>
            <select className="in" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Pick one</option>
              {shownKinds.map((kind) => (
                <option key={kind.key} value={kind.key}>
                  {kind.name}
                </option>
              ))}
            </select>
          </label>
          <NameBox kind="vendor" label="Vendor" value={vendor} onChange={setVendor} placeholder="Who we paid" />
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            <span className="lbl">Amount, before tax *</span>
            <input
              className="in"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="$0.00"
              inputMode="decimal"
            />
          </label>
          <label>
            <span className="lbl">Sales tax paid</span>
            <input
              className="in"
              value={salesTax}
              onChange={(e) => setSalesTax(e.target.value)}
              placeholder="$0.00"
              inputMode="decimal"
            />
          </label>
          <label>
            <span className="lbl">Paid with *</span>
            <select className="in" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
              {waysToPay().map(([method, label]) => (
                <option key={method} value={method}>
                  {method === "partner_personal" && currentWorkers().length ? `${OwnerWord()} or worker paid` : label}
                </option>
              ))}
            </select>
          </label>
          {payment === "partner_personal" ? (
            <>
              <WhichOwner orWorker value={partner} onChange={setPartner} />
              {paidByWorker ? null : (
                <label>
                  <span className="lbl">Pay back, or add to capital? *</span>
                  <select
                    className="in"
                    value={personalChoice ?? ""}
                    onChange={(e) => setPersonalChoice((e.target.value || null) as PersonalPaymentChoice)}
                  >
                    <option value="">Pick one</option>
                    <option value="pay_back">Pay them back</option>
                    <option value="add_to_capital">Add to their capital</option>
                  </select>
                </label>
              )}
            </>
          ) : null}
          <label>
            <span className="lbl">Note</span>
            <input className="in" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </label>
          <label>
            <span className="lbl">Receipt photo</span>
            <input
              className="in"
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              onChange={(e) => setReceipt(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        {receiptUrl ? <img className="expense-receipt" src={receiptUrl} alt="Receipt" /> : null}

        <div className="lbl">What the app will post</div>
        <table className="purchase-lines">
          <tbody>
            {preview.lines.map((line, index) => (
              <tr key={index}>
                <td>
                  {line.creditCents > 0 ? "Credit" : "Debit"} {line.account}
                </td>
                <td className="memo">{line.memo}</td>
                <td className="amount">{formatCents(line.creditCents > 0 ? line.creditCents : line.debitCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {preview.problems.map((problem) => (
          <div key={problem} role="alert" className="purchase-error">
            {problem}
          </div>
        ))}
        {preview.warnings.map((warning) => (
          <div key={warning} className="purchase-warning">
            {warning}
          </div>
        ))}
        {serverError || kinds.error ? (
          <div role="alert" className="purchase-error">
            {serverError || kinds.error}
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeExpense}>
            Cancel
          </button>
          <button className="btn" disabled={!preview.canSave || saving} onClick={save}>
            {saving ? "Saving…" : "Save expense"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
