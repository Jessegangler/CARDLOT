// Grading screen (flowchart B1 E). Send: add cards by serial, the grader, fee per card, shipping and insurance, and
// what paid. Each card goes to At grader and its cost goes up by the fee plus its share of shipping (a Draft for
// Jesse). Back from grader: find the card by serial and mark it received.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import "../inventory.css";
import {
  PARTNER_LABELS,
  PAYMENT_LABELS,
  formatCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../purchase/purchaseLogic";
import { CardSerialBox } from "../suggest/CardSerialBox";
import { buildGradingRequest, findCard, markReceived, postGrading } from "./gradingApi";
import { GRADERS, buildGradingPreview, type Grader, type GradingCard } from "./gradingLogic";

type Step = "send" | "received";
const PAYMENT_ORDER: PaymentMethod[] = ["bank", "paypal", "venmo", "zelle", "partner_personal"];
const PARTNER_ORDER: PartnerName[] = ["jesse", "lucas", "jaren"];

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

export function GradingModal({ v }: ViewProps) {
  const [step, setStep] = useState<Step>("send");
  const [grader, setGrader] = useState<Grader>("PSA");
  const [date, setDate] = useState(todayLocal);
  const [cards, setCards] = useState<GradingCard[]>([]);
  const [serial, setSerial] = useState("");
  const [feePerCard, setFeePerCard] = useState("");
  const [shippingAndInsurance, setShippingAndInsurance] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("bank");
  const [partner, setPartner] = useState<PartnerName>("lucas");
  const [personalChoice, setPersonalChoice] = useState<PersonalPaymentChoice>(null);
  const [received, setReceived] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const input = { cards, feePerCard, shippingAndInsurance, payment, partner, personalChoice };
  const preview = buildGradingPreview(input);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(false);
  };

  const addCard = () =>
    run(async () => {
      const found = await findCard(serial);
      if (cards.some((card) => card.cardId === found.id)) throw new ApiError(`${found.serial} is already added.`, 0);
      setCards([...cards, { cardId: found.id, serial: found.serial, description: found.description }]);
      setSerial("");
    });

  const send = () =>
    run(async () => {
      await postGrading(buildGradingRequest(input, date, grader));
      v.saveGrading(cards.length, grader, formatCents(preview.totalCents));
    });

  const receive = () =>
    run(async () => {
      const found = await findCard(serial);
      const card = await markReceived(found.id);
      setReceived([`${card.serial} ${card.description}`, ...received]);
      setSerial("");
    });

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Grading</h2>
          <button className="btn2" onClick={v.closeGrading} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="show-cash-steps" role="tablist">
          {(["send", "received"] as Step[]).map((each) => (
            <button
              key={each}
              role="tab"
              aria-selected={step === each}
              className={step === each ? "btn2 show-cash-step on" : "btn2 show-cash-step"}
              onClick={() => {
                setStep(each);
                setError(null);
              }}
            >
              {each === "send" ? "Send to grader" : "Back from grader"}
            </button>
          ))}
        </div>

        <div className="purchase-card-row trade-section">
          <CardSerialBox
            className="purchase-card-name"
            value={serial}
            onChange={setSerial}
            statuses={step === "send" ? undefined : ["at_grader"]}
            taken={step === "send" ? cards.map((card) => card.serial) : undefined}
          />
          <button
            className="btn2"
            disabled={serial.trim() === "" || busy}
            onClick={step === "send" ? addCard : receive}
          >
            {step === "send" ? "Add card" : "Mark received"}
          </button>
        </div>

        {step === "send" ? (
          <>
            {cards.map((card, index) => (
              <div key={card.cardId} className="show-mode-line">
                <span>
                  {card.serial} {card.description}
                </span>
                <span>+{formatCents(preview.addedCents[index] ?? 0)} cost</span>
                <button
                  className="btn2"
                  aria-label={`Remove ${card.serial}`}
                  onClick={() => setCards(cards.filter((each) => each.cardId !== card.cardId))}
                >
                  ✕
                </button>
              </div>
            ))}

            <div className="purchase-grid">
              <label>
                <span className="lbl">Grader *</span>
                <select className="in" value={grader} onChange={(e) => setGrader(e.target.value as Grader)}>
                  {GRADERS.map((each) => (
                    <option key={each}>{each}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="lbl">Date sent *</span>
                <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label>
                <span className="lbl">Fee per card *</span>
                <input
                  className="in"
                  value={feePerCard}
                  onChange={(e) => setFeePerCard(e.target.value)}
                  placeholder="$0.00"
                />
              </label>
              <label>
                <span className="lbl">Shipping and insurance</span>
                <input
                  className="in"
                  value={shippingAndInsurance}
                  onChange={(e) => setShippingAndInsurance(e.target.value)}
                  placeholder="$0.00"
                />
              </label>
              <label>
                <span className="lbl">Paid with *</span>
                <select className="in" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
                  {PAYMENT_ORDER.map((method) => (
                    <option key={method} value={method}>
                      {PAYMENT_LABELS[method]}
                    </option>
                  ))}
                </select>
              </label>
              {payment === "partner_personal" ? (
                <>
                  <label>
                    <span className="lbl">Which partner paid *</span>
                    <select className="in" value={partner} onChange={(e) => setPartner(e.target.value as PartnerName)}>
                      {PARTNER_ORDER.map((name) => (
                        <option key={name} value={name}>
                          {PARTNER_LABELS[name]}
                        </option>
                      ))}
                    </select>
                  </label>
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
                </>
              ) : null}
            </div>

            <div className="lbl">
              Debit 1290 Card Inventory {formatCents(preview.totalCents)} (added to the cards' cost). Credit{" "}
              {preview.paidFrom} {formatCents(preview.totalCents)}.
            </div>
            {preview.problems.map((problem) => (
              <div key={problem} role="alert" className="purchase-error">
                {problem}
              </div>
            ))}
          </>
        ) : (
          <>
            <div className="lbl">The card goes from At grader back to Hold.</div>
            {received.map((line) => (
              <div key={line} className="show-mode-line">
                <span>{line}</span>
                <span>Received</span>
              </div>
            ))}
          </>
        )}

        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeGrading}>
            {step === "send" ? "Cancel" : "Done"}
          </button>
          {step === "send" ? (
            <button className="btn" disabled={!preview.canSave || busy} onClick={send}>
              {busy ? "Saving…" : "Send to grader"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
