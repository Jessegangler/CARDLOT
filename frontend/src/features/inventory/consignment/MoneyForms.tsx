// The small forms that move money: a seller sold a card of ours, we lost someone's card, and settling up.

import { accountsToBePaidInto, accountsToPayWith, paymentName } from "../../../lib/moneyAccounts";
import { useState, type FormEvent } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { SALE_PAYMENT_LABELS } from "../sale/saleLogic";
import {
  markLost,
  recordPayment,
  soldBySeller,
  type ConsignedCard,
  type Consignment,
  type Direction,
  type PaymentMethod,
} from "./consignmentApi";
import { doWePay, feeCents, knowsFee, type Person } from "./consignmentLogic";
import { FormEnd } from "./FormEnd";

interface FormProps {
  today: string;
  /** Jesse's own entries are posted at once; the others wait for him as drafts. */
  postNow: boolean;
  saved: (message: string) => void;
  close: () => void;
}

const typed = (cents: number) => (cents / 100).toFixed(2);
const draftNote = (postNow: boolean) => (postNow ? "" : " Draft for the approver.");

export function SoldForm({ deal, card, today, postNow, saved, close }: FormProps & CardOfDeal) {
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState<string | null>(null);
  const [day, setDay] = useState(today);
  const { busy, error, run } = useAction();
  const priceCents = parseDollarsToCents(price);
  // Left out when it isn't known here (#582): the server takes the fee of the deal.
  const isFeeKnown = knowsFee(deal);
  const kept = fee === null ? feeCents(deal, priceCents ?? 0) : parseDollarsToCents(fee);
  const ready = Boolean(priceCents) && kept !== null && kept <= (priceCents ?? 0);
  const due = (priceCents ?? 0) - (kept ?? 0);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    const sale = {
      card_id: card.card_id,
      sale_date: day,
      price_cents: priceCents ?? 0,
      fee_cents: isFeeKnown || fee?.trim() ? (kept ?? 0) : null,
    };
    void run(
      () => soldBySeller(deal.id, sale, postNow),
      () =>
        saved(
          `${card.serial} sold by ${deal.name}.${isFeeKnown ? ` They owe us ${formatCents(due)}.` : ""}${draftNote(postNow)}`,
        ),
    );
  };
  return (
    <form className="consign-form" onSubmit={submit} aria-label={`${card.serial} was sold`}>
      <div className="purchase-grid">
        <MoneyBox label="Sold for *" value={price} change={setPrice} />
        <MoneyBox label="They kept" value={fee ?? (priceCents && isFeeKnown ? typed(kept ?? 0) : "")} change={setFee} />
        <DayBox label="Sold on *" value={day} change={setDay} />
      </div>
      {ready && (isFeeKnown || fee?.trim()) ? <p className="consign-note">They owe us {formatCents(due)}.</p> : null}
      {isFeeKnown ? null : <p className="consign-note">Leave “They kept” empty to go by the deal.</p>}
      <FormEnd error={error} busy={busy || !ready} save="Save the sale" close={close} />
    </form>
  );
}

interface CardOfDeal {
  deal: Consignment;
  card: ConsignedCard;
}

export function LostForm({ deal, card, today, postNow, saved, close }: FormProps & CardOfDeal) {
  const [owed, setOwed] = useState(card.lowest_price_cents ? typed(card.lowest_price_cents) : "");
  const [day, setDay] = useState(today);
  const { busy, error, run } = useAction();
  const cents = parseDollarsToCents(owed);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(
      () => markLost(deal.id, card.card_id, cents ?? 0, day, postNow),
      () => saved(`${card.serial} marked lost. We owe ${deal.name} ${formatCents(cents ?? 0)}.${draftNote(postNow)}`),
    );
  };
  return (
    <form className="consign-form" onSubmit={submit} aria-label={`${card.serial} was lost`}>
      <div className="purchase-grid">
        <MoneyBox label="What we owe them for it" value={owed} change={setOwed} />
        <DayBox label="Date *" value={day} change={setDay} />
      </div>
      <FormEnd error={error} busy={busy || cents === null} save="Mark as lost" close={close} />
    </form>
  );
}

const METHODS = { bank: "Business bank account", ...SALE_PAYMENT_LABELS };

/** What we owe an owner can go on a credit card. What a seller owes us can't come in on one. */
const methodsFor = (direction: Direction): PaymentMethod[] => [
  ...(Object.keys(METHODS) as (keyof typeof METHODS)[]),
  ...(direction === "in" ? accountsToPayWith() : accountsToBePaidInto()),
];

interface PaymentFormProps extends FormProps {
  person: Person;
  direction: Direction;
}

export function PaymentForm({ person, direction, today, postNow, saved, close }: PaymentFormProps) {
  const openCents = person.openCents ?? 0;
  const wePay = doWePay(direction, openCents);
  const [amount, setAmount] = useState(typed(Math.abs(openCents)));
  const [method, setMethod] = useState<PaymentMethod>("bank");
  const [day, setDay] = useState(today);
  const { busy, error, run } = useAction();
  const cents = parseDollarsToCents(amount);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const payment = {
      contact_id: person.contact_id,
      direction,
      paid_date: day,
      amount_cents: cents ?? 0,
      payment_method: method,
      is_back: openCents < 0,
    };
    const what = wePay ? `Paid ${person.name}` : `${person.name} paid us`;
    void run(
      () => recordPayment(payment, postNow),
      () => saved(`${what} ${formatCents(cents ?? 0)}.${draftNote(postNow)}`),
    );
  };
  return (
    <form className="consign-form" onSubmit={submit} aria-label="Payment">
      <div className="purchase-grid">
        <MoneyBox label={wePay ? "We paid them *" : "They paid us *"} value={amount} change={setAmount} />
        <label>
          <span className="lbl">{wePay ? "Paid from" : "Came in by"} *</span>
          <select className="in" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {methodsFor(wePay ? "in" : "out").map((key) => (
              <option key={key} value={key}>
                {paymentName(key, METHODS)}
              </option>
            ))}
          </select>
        </label>
        <DayBox label="Date *" value={day} change={setDay} />
      </div>
      <p className="consign-note">This records a payment that was already made. CARDLOT doesn&apos;t send money.</p>
      <FormEnd error={error} busy={busy || !cents} save="Save the payment" close={close} />
    </form>
  );
}

interface BoxProps {
  label: string;
  value: string;
  change: (value: string) => void;
}

export function MoneyBox({ label, value, change }: BoxProps) {
  return (
    <label>
      <span className="lbl">{label}</span>
      <input
        className="in"
        inputMode="decimal"
        placeholder="$0.00"
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}

export function DayBox({ label, value, change }: BoxProps) {
  return (
    <label>
      <span className="lbl">{label}</span>
      <input className="in" type="date" required value={value} onChange={(e) => change(e.target.value)} />
    </label>
  );
}
