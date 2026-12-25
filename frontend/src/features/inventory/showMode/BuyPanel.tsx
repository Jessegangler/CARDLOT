// Everything bought from one person: the cards, one price for all of them, and how we pay. Enter in a title adds the next
// card, Enter in an empty one goes to the price, and Enter there books it.

import { accountsToPayWith, paymentName } from "../../../lib/moneyAccounts";
import { useEffect, useRef } from "react";
import {
  formatCents,
  PARTNER_LABELS,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../purchase/purchaseLogic";
import { NameBox, TitleBox } from "../suggest/FormBoxes";
import { BUY_PAYMENT_LABELS, checkBuy, type BuyCard, type BuyDraft } from "./buyLogic";

const PAYMENTS: PaymentMethod[] = ["show_cash", "venmo", "paypal", "zelle", "bank", "partner_personal"];

interface BuyPanelProps {
  draft: BuyDraft;
  setDraft: (change: Partial<BuyDraft>) => void;
  /** The lot when nobody types one. */
  suggestedLot: string;
  busy: boolean;
  onBook: () => void;
  /** Correcting a buy that is in the books. */
  changing?: boolean;
}

export function BuyPanel({ draft, setDraft, suggestedLot, busy, onBook, changing }: BuyPanelProps) {
  const rows = useRef<HTMLDivElement>(null);
  const total = useRef<HTMLInputElement>(null);
  const { cards } = draft;
  const before = useRef({ id: draft.id, count: cards.length });
  useEffect(() => {
    // Ready to type the card that was just added, or the first one of the next buy.
    const { id, count } = before.current;
    before.current = { id: draft.id, count: cards.length };
    const row = id !== draft.id ? ":first-child" : cards.length > count ? ":last-child" : null;
    if (row) rows.current?.querySelector<HTMLElement>(`:scope > ${row} input`)?.focus();
  }, [draft.id, cards.length]);

  const { shares, totalCents, problem } = checkBuy(draft);
  const bookOnEnter = (key: string) => {
    if (key === "Enter" && !problem && !busy) onBook();
  };
  const change = (index: number, part: Partial<BuyCard>) =>
    setDraft({ cards: cards.map((card, at) => (at === index ? { ...card, ...part } : card)) });
  const another = () => setDraft({ cards: [...cards, { title: "", price: "" }] });
  let share = 0;

  return (
    <>
      <NameBox
        kind="vendor"
        value={draft.vendor}
        onChange={(vendor) => setDraft({ vendor })}
        placeholder="Vendor, if you know the name"
        ariaLabel="Vendor"
      />
      <label>
        <span className="lbl">Lot</span>
        <input
          className="in"
          value={draft.lot ?? suggestedLot}
          onChange={(e) => setDraft({ lot: e.target.value })}
          placeholder="No lot"
          maxLength={120}
        />
      </label>
      <div ref={rows} className="show-mode-cards">
        {cards.map((card, index) => {
          const its = card.title.trim() || card.price.trim() ? shares[share++] : undefined;
          return (
            <div key={index} className="show-mode-row">
              <TitleBox
                className="show-mode-what"
                value={card.title}
                onChange={(title) => change(index, { title })}
                onEnter={() => (card.title.trim() ? another() : total.current?.focus())}
                placeholder="Year, set, player, number"
                ariaLabel={`Card bought ${index + 1}`}
              />
              {cards.length > 1 ? (
                <>
                  <input
                    className="in show-mode-price"
                    value={card.price}
                    onChange={(e) => change(index, { price: e.target.value })}
                    onKeyDown={(e) => bookOnEnter(e.key)}
                    placeholder={its === undefined ? "Price" : formatCents(its)}
                    inputMode="decimal"
                    aria-label={`Price of card ${index + 1}`}
                  />
                  <button
                    className="btn2"
                    aria-label={`Take out card ${index + 1}`}
                    onClick={() => setDraft({ cards: cards.filter((_, at) => at !== index) })}
                  >
                    ✕
                  </button>
                </>
              ) : null}
            </div>
          );
        })}
      </div>
      <button className="btn2" onClick={another}>
        + Another card
      </button>
      <label>
        <span className="lbl">Or small cards for the low-value pile, by count</span>
        <input
          className="in show-mode-count"
          value={draft.pileCount}
          onChange={(e) => setDraft({ pileCount: e.target.value })}
          placeholder="How many"
          inputMode="numeric"
        />
      </label>

      <label>
        <span className="lbl">What we pay, for everything</span>
        <input
          ref={total}
          className="in show-mode-total"
          value={draft.total}
          onChange={(e) => setDraft({ total: e.target.value })}
          onKeyDown={(e) => bookOnEnter(e.key)}
          placeholder="$0.00"
          inputMode="decimal"
        />
      </label>

      <div className="show-mode-tabs show-mode-pay" role="group" aria-label="How we pay">
        {[...PAYMENTS, ...accountsToPayWith()].map((each) => (
          <button
            key={each}
            className={draft.payment === each ? "btn show-mode-big" : "btn2 show-mode-big"}
            aria-pressed={draft.payment === each}
            onClick={() => setDraft({ payment: each })}
          >
            {paymentName(each, BUY_PAYMENT_LABELS)}
          </button>
        ))}
      </div>
      {draft.payment === "partner_personal" ? (
        <div className="show-mode-row">
          <select
            className="in"
            aria-label="Which partner paid"
            value={draft.partner}
            onChange={(e) => setDraft({ partner: e.target.value as PartnerName })}
          >
            {Object.entries(PARTNER_LABELS).map(([partner, name]) => (
              <option key={partner} value={partner}>
                {name}
              </option>
            ))}
          </select>
          <select
            className="in"
            aria-label="Pay back, or add to capital?"
            value={draft.personalChoice ?? ""}
            onChange={(e) => setDraft({ personalChoice: (e.target.value || null) as PersonalPaymentChoice })}
          >
            <option value="">Pay back, or capital?</option>
            <option value="pay_back">Pay them back</option>
            <option value="add_to_capital">Add to their capital</option>
          </select>
        </div>
      ) : null}

      <button className="btn show-mode-big" disabled={problem !== "" || busy} onClick={onBook}>
        {busy ? "Booking…" : changing ? "Save the change" : problem ? "Buy" : `Buy for ${formatCents(totalCents)}`}
      </button>
      {problem && !busy && (draft.total.trim() || cards.some((card) => card.price.trim())) ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
    </>
  );
}
