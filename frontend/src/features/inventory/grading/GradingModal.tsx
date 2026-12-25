// Send cards for grading (flowchart B1 E): pick the cards, the grader, when they should be back, the fee per card,
// shipping and insurance, and what paid. Each card goes to At grader and its cost goes up by the fee plus its share of
// shipping (a Draft for Jesse). Cards are taken in again on the At grader page (GradingTab.tsx).

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import { todayLocal } from "../../performance/dateRange";
import { cardLink } from "../cards/cardLink";
import { CardPicker } from "../cards/CardPicker";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import "../inventory.css";
import {
  PARTNER_LABELS,
  PAYMENT_LABELS,
  formatCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../purchase/purchaseLogic";
import { buildGradingRequest, postGrading } from "./gradingApi";
import { GRADERS, buildGradingPreview, type Grader, type GradingCard } from "./gradingLogic";

const PAYMENT_ORDER: PaymentMethod[] = ["bank", "paypal", "venmo", "zelle", "partner_personal"];
const PARTNER_ORDER: PartnerName[] = ["jesse", "lucas", "jaren"];

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

export function GradingModal({ v }: ViewProps) {
  useEscapeToClose(v.closeGrading);
  const [grader, setGrader] = useState<Grader>("PSA");
  const [date, setDate] = useState(todayLocal);
  const [cards, setCards] = useState<GradingCard[]>([]);
  const [expectedReturn, setExpectedReturn] = useState("");
  const [feePerCard, setFeePerCard] = useState("");
  const [shippingAndInsurance, setShippingAndInsurance] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("bank");
  const [partner, setPartner] = useState<PartnerName>("lucas");
  const [personalChoice, setPersonalChoice] = useState<PersonalPaymentChoice>(null);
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

  const send = () =>
    run(async () => {
      await postGrading(buildGradingRequest(input, date, grader, expectedReturn));
      v.saveGrading(cards.length, grader, formatCents(preview.totalCents));
    });

  return (
    <Overlay label="Send cards for grading">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Send cards for grading</h2>
          <button className="btn2" onClick={v.closeGrading} aria-label="Close">
            ✕
          </button>
        </div>

        <CardPicker
          label="Cards to send *"
          ownOnly
          picked={cards.map((card) => card.cardId)}
          onPick={({ id, serial, description }) => setCards([...cards, { cardId: id, serial, description }])}
        />
        {cards.map((card, index) => (
          <div key={card.cardId} className="show-mode-line">
            <span {...cardLink({ id: card.cardId, title: card.description })}>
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

        <LiveOnEbayWarning cardIds={cards.map((card) => card.cardId)} />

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
            <span className="lbl">Expected back</span>
            <input
              className="in"
              type="date"
              min={date}
              value={expectedReturn}
              onChange={(e) => setExpectedReturn(e.target.value)}
            />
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
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeGrading}>
            Cancel
          </button>
          <button className="btn" disabled={!preview.canSave || busy} onClick={send}>
            {busy ? "Saving…" : "Send to grader"}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
