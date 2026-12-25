// Show cash screen (flowchart page B1, section C: buying with cash at a card show).
// Three steps: take cash out before the show, close the show (count what is left), put it back in the bank.
// Take out and deposit post to POST /api/bookkeeping/events/transfer as Drafts for Jesse to post.
// Close the show posts the count to POST /api/bookkeeping/events/show-cash-count; over or short goes to 9000.
// "Cash spent" is typed here. A show run in Events works out its own cash (expected_cash_cents in card_shows.py).

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import "../inventory.css";
import { formatCents } from "../purchase/purchaseLogic";
import { buildTransferRequest, loadCashAccounts, postShowCashCount, postTransfer } from "./showCashApi";
import { closeShow, describeDifference, transferAmountProblem, type ShowCashStep } from "./showCashLogic";

const STEP_LABELS: Record<ShowCashStep, string> = {
  take_out: "1. Take cash out",
  close: "2. Close the show",
  deposit: "3. Put it back",
};
const STEPS: ShowCashStep[] = ["take_out", "close", "deposit"];

/** Today's date on this device, as YYYY-MM-DD. */
function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function ShowCashModal({ v }: ViewProps) {
  useEscapeToClose(v.closeShowCash);
  const [step, setStep] = useState<ShowCashStep>("take_out");
  const [date, setDate] = useState(todayLocal);
  const [amount, setAmount] = useState("");
  const [takenOut, setTakenOut] = useState("");
  const [spent, setSpent] = useState("");
  const [counted, setCounted] = useState("");
  const [saving, setSaving] = useState(false);
  const [countSaved, setCountSaved] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const isTransfer = step !== "close";
  const amountProblem = isTransfer ? transferAmountProblem(amount) : null;
  const close = closeShow({ takenOut, spent, counted });

  const changeStep = (next: ShowCashStep) => {
    setStep(next);
    setServerError(null);
  };

  /** Any change to the numbers means the saved count is out of date. */
  const changeCount = (setter: (value: string) => void, value: string) => {
    setter(value);
    setCountSaved(false);
  };

  const saveCount = async () => {
    setSaving(true);
    setServerError(null);
    try {
      await postShowCashCount({
        entry_date: date,
        reference: "Show cash count",
        expected_cash_cents: close.expectedLeftCents,
        counted_cash_cents: close.countedCents,
        post_now: false,
      });
      setCountSaved(true);
      v.sayShowCash(
        close.differenceCents === 0 ? "Count saved. Cash matches." : "Count saved as a draft for the approver.",
      );
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    }
    setSaving(false);
  };

  const depositCounted = () => {
    setAmount(formatCents(close.countedCents).replace("$", "").replace(/,/g, ""));
    changeStep("deposit");
  };

  const save = async () => {
    if (step === "close") return;
    setSaving(true);
    setServerError(null);
    try {
      const accounts = await loadCashAccounts();
      const request = buildTransferRequest(step, accounts, date, amount);
      await postTransfer(request);
      v.saveShowCash(step === "take_out" ? "Cash taken out" : "Cash deposit", formatCents(request.amount_cents));
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  return (
    <Overlay label="Show cash">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Show cash</h2>
          <button className="btn2" onClick={v.closeShowCash} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="show-cash-steps" role="tablist">
          {STEPS.map((each) => (
            <button
              key={each}
              role="tab"
              aria-selected={step === each}
              className={step === each ? "btn2 show-cash-step on" : "btn2 show-cash-step"}
              onClick={() => changeStep(each)}
            >
              {STEP_LABELS[each]}
            </button>
          ))}
        </div>

        {isTransfer ? (
          <div className="purchase-grid">
            <label>
              <span className="lbl">Date *</span>
              <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label>
              <span className="lbl">{step === "take_out" ? "Cash taken out of the bank *" : "Cash put back in *"}</span>
              <input
                className="in"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="$0.00"
                inputMode="decimal"
              />
            </label>
            <div className="lbl show-cash-explain">
              {step === "take_out"
                ? "Moves money from the business bank to 1280 Cash-on-Hand."
                : "Moves money from 1280 Cash-on-Hand back to the business bank. It is matched to the bank deposit."}
            </div>
          </div>
        ) : (
          <>
            <div className="purchase-grid narrow">
              <label>
                <span className="lbl">Cash taken out</span>
                <input
                  className="in"
                  value={takenOut}
                  onChange={(e) => changeCount(setTakenOut, e.target.value)}
                  placeholder="$0.00"
                />
              </label>
              <label>
                <span className="lbl">Cash spent at the show</span>
                <input
                  className="in"
                  value={spent}
                  onChange={(e) => changeCount(setSpent, e.target.value)}
                  placeholder="$0.00"
                />
              </label>
              <label>
                <span className="lbl">Cash counted now *</span>
                <input
                  className="in"
                  value={counted}
                  onChange={(e) => changeCount(setCounted, e.target.value)}
                  placeholder="$0.00"
                />
              </label>
            </div>
            <table className="purchase-lines">
              <tbody>
                <tr>
                  <td>Should be left</td>
                  <td className="amount">{formatCents(Math.max(close.expectedLeftCents, 0))}</td>
                </tr>
                <tr>
                  <td>Counted</td>
                  <td className="amount">{formatCents(close.countedCents)}</td>
                </tr>
              </tbody>
            </table>
            {close.problems.length === 0 && counted.trim() !== "" ? (
              <div className={close.differenceCents === 0 ? "lbl" : "purchase-warning"}>
                {describeDifference(close.differenceCents, formatCents)}
              </div>
            ) : null}
          </>
        )}

        {close.problems.length > 0 && !isTransfer
          ? close.problems.map((problem) => (
              <div key={problem} role="alert" className="purchase-error">
                {problem}
              </div>
            ))
          : null}
        {isTransfer && amount.trim() !== "" && amountProblem ? (
          <div role="alert" className="purchase-error">
            {amountProblem}
          </div>
        ) : null}
        {serverError ? (
          <div role="alert" className="purchase-error">
            {serverError}
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeShowCash}>
            Cancel
          </button>
          {isTransfer ? (
            <button className="btn" disabled={amountProblem !== null || saving} onClick={save}>
              {saving ? "Saving…" : step === "take_out" ? "Save cash taken out" : "Save deposit"}
            </button>
          ) : (
            <>
              <button
                className="btn2"
                disabled={close.problems.length > 0 || counted.trim() === "" || saving || countSaved}
                onClick={saveCount}
              >
                {countSaved ? "Count saved" : saving ? "Saving…" : "Save the count"}
              </button>
              <button className="btn" disabled={!countSaved || close.countedCents <= 0} onClick={depositCounted}>
                Deposit the counted cash
              </button>
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}
