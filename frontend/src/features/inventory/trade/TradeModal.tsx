// Trade screen (flowchart page B1, section D, and #271).
// Pick our cards going out and what each counts for, add the new cards coming in, and say who pays cash on top, if any.
// The rules live in tradeLogic.ts; the request lives in tradeApi.ts.
// Save sends POST /api/bookkeeping/events/trade: posted at once when Jesse saves it, a Draft for Jesse otherwise.
// Several cards coming in are a lot named after the vendor and numbered, set on the cards once the trade is saved.
// At a card show (Show mode) the show books it: the date is the show's, and the cash goes through the box.
// The store is typed as text, so `store_id` stays null.

import { accountsToPayWith, paymentName } from "../../../lib/moneyAccounts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cardLinkAtShow } from "../cards/cardLink";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { ApiError } from "../../../lib/apiClient";
import { can } from "../../../lib/whoIsIn";
import type { TaxRule } from "../../../lib/salesTax";
import { useEscapeToClose } from "../../../lib/useEscape";
import "../inventory.css";
import { useSalesTaxOn } from "../../settings/useSalesTaxOn";
import { todayLocal } from "../../performance/dateRange";
import { newLotFor } from "../purchase/purchaseApi";
import { newClientId } from "../showMode/showModeLogic";
import {
  countCards,
  formatCents,
  PAYMENT_LABELS,
  type PaymentMethod,
  type PurchaseCardInput,
} from "../purchase/purchaseLogic";
import { CardPicker } from "../cards/CardPicker";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import { putInLot } from "../cards/cardsApi";
import { NameBox, TitleBox } from "../suggest/FormBoxes";
import { buildTradeRequest, postTrade } from "./tradeApi";
import {
  buildTradePreview,
  cashOnTopCents,
  costLeavingCents,
  describeTrade,
  withKnownValue,
  type CashDirection,
  type TradedCardInput,
  type TradeInput,
} from "./tradeLogic";

const BLANK_IN: PurchaseCardInput = { description: "", price: "" };

const DIRECTIONS: { value: CashDirection; label: string }[] = [
  { value: "none", label: "No cash" },
  { value: "we_pay", label: "↗ We pay them" },
  { value: "they_pay", label: "↙ They pay us" },
];
const CASH_METHODS: PaymentMethod[] = ["show_cash", "bank", "venmo", "paypal", "zelle"];
const TRADERS = [
  { toReseller: false, label: "A collector" },
  { toReseller: true, label: "A store or dealer that will resell it" },
];

interface TradeModalProps extends ViewProps {
  /** Opened from a card show. `save` books it there, and closes this. */
  atShow?: {
    name: string;
    /** The sales tax where the show is. */
    tax: TaxRule;
    /** The other person can see the screen: leave out what our cards cost, and the entry. */
    hideCosts: boolean;
    close: () => void;
    save: (vendor: string, trade: TradeInput) => Promise<void> | void;
    /** What the boxes start with. */
    start: { vendor: string; trade: TradeInput };
    /** Called with every change, so a half-typed trade is kept. */
    onTyped?: (vendor: string, trade: TradeInput) => void;
    /** Empties a half-typed trade and closes this. */
    clear?: () => void;
    /** A trade in the books, to correct. `note` says what the new cash on top does to the show. */
    changing?: { note: (cashOnTopCents: number) => ReactNode };
  };
}

export function TradeModal({ v, atShow }: TradeModalProps) {
  const close = atShow?.close ?? v.closeTrade;
  useEscapeToClose(close);
  const before = atShow?.start;
  const changing = atShow?.changing;
  const [clientId] = useState(newClientId);
  const [store, setStore] = useState(before?.vendor ?? "");
  const [date, setDate] = useState(todayLocal);
  const [cardsOut, setCardsOut] = useState<TradedCardInput[]>(before?.trade.cardsOut ?? []);
  const [typedCardsIn, setCardsIn] = useState<PurchaseCardInput[]>(before?.trade.cardsIn ?? [{ ...BLANK_IN }]);
  const [direction, setDirection] = useState<CashDirection>(before?.trade.direction ?? "none");
  const [cash, setCash] = useState(before?.trade.cash ?? "");
  const [cashMethod, setCashMethod] = useState<PaymentMethod>("show_cash");
  // At a show everyone counts as a collector.
  const [toReseller, setToReseller] = useState<boolean | null>(atShow ? false : null);
  // Away from a show a trade is taxed where the business is.
  const taxOn = useSalesTaxOn(atShow ? "" : date);
  const tax = atShow ? atShow.tax : taxOn.ruleFor(taxOn.homeState);
  const isTaxed = tax === null || tax.percent > 0;
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const cardsIn = withKnownValue({ cardsOut, cardsIn: typedCardsIn, direction, cash });
  const trade: TradeInput = {
    cardsOut,
    cardsIn,
    direction,
    cash,
    cashMethod,
    toReseller: isTaxed ? toReseller : false,
  };
  const preview = buildTradePreview(trade, tax);
  const typed = useRef(atShow?.onTyped);
  useEffect(() => {
    typed.current = atShow?.onTyped;
  });
  const tradeText = JSON.stringify({ cardsOut, cardsIn: typedCardsIn, direction, cash, cashMethod, toReseller });
  useEffect(() => typed.current?.(store, JSON.parse(tradeText) as TradeInput), [store, tradeText]);
  const canPost = v.canPost;
  const storeMissing = !atShow && store.trim() === ""; // At a booth, people walk up.

  const save = async () => {
    setSaving(true);
    setServerError(null);
    try {
      if (atShow) return await atShow.save(store, trade);
      const form = { ...trade, clientId, entryDate: date, reference: `Trade at ${store.trim()}` };
      const lot = await newLotFor(store, countCards(cardsIn));
      const saved = await postTrade(buildTradeRequest(form, canPost));
      let note = lot ? `The new cards are in the lot ${lot}.` : "";
      try {
        if (lot)
          await putInLot(
            saved.cards.map((card) => card.id),
            lot,
          );
      } catch {
        // The trade itself is saved: an error here would read as if it wasn't.
        note = `The new cards did not go in the ${lot} lot: set it in Card details.`;
      }
      v.saveTrade(cardsOut.length, cardsIn.length, canPost, note);
    } catch (error) {
      // Keep the screen open; the server's words say which card or amount to fix.
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  const changeCredit = (cardId: number, credit: string) =>
    setCardsOut(cardsOut.map((out) => (out.card.id === cardId ? { ...out, credit } : out)));
  const changeIn = (index: number, change: Partial<PurchaseCardInput>) =>
    setCardsIn(typedCardsIn.map((card, i) => (i === index ? { ...card, ...change } : card)));

  const title = changing ? "Change the trade" : atShow ? `Trade at ${atShow.name}` : "Trade";
  return (
    <Overlay label={title}>
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">{title}</h2>
          <button className="btn2" onClick={close} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="purchase-grid">
          <NameBox
            kind="vendor"
            label={atShow ? "Vendor, if you know the name" : "Vendor *"}
            value={store}
            onChange={setStore}
            placeholder="Who we traded with"
          />
          {atShow ? null : (
            <label>
              <span className="lbl">Date *</span>
              <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          )}
        </div>

        <CardPicker
          label="Our cards going out *"
          ownOnly
          hideCosts={atShow?.hideCosts}
          picked={cardsOut.map(({ card }) => card.id)}
          onPick={(card) => setCardsOut([...cardsOut, { card, credit: "" }])}
        />
        {cardsOut.map(({ card, credit }) => (
          <div key={card.id} className="purchase-card-row">
            <span className="purchase-card-name">
              <span {...cardLinkAtShow({ id: card.id, title: card.description }, atShow?.hideCosts ?? false)}>
                {card.description}
              </span>
              <span className="picked-card-note">
                {card.serial} · {atShow?.hideCosts ? null : `cost ${formatCents(costLeavingCents(card))} · `}
                {card.listed_price_cents === null
                  ? "no listed price"
                  : `listed at ${formatCents(card.listed_price_cents)}`}
                {card.group_count > 1 ? ` · one of ${card.group_count}` : ""}
              </span>
            </span>
            <input
              className="in purchase-card-price"
              value={credit}
              onChange={(e) => changeCredit(card.id, e.target.value)}
              placeholder="Counts for"
              inputMode="decimal"
              aria-label={`${card.serial} credit`}
            />
            <button
              className="btn2"
              onClick={() => setCardsOut(cardsOut.filter((out) => out.card.id !== card.id))}
              aria-label={`Remove ${card.serial}`}
            >
              Remove
            </button>
          </div>
        ))}

        <LiveOnEbayWarning cardIds={cardsOut.map(({ card }) => card.id)} />

        <div className="lbl trade-section">New cards coming in</div>
        {cardsIn.map((card, index) => (
          <div key={index} className="purchase-card-row">
            <TitleBox
              className="purchase-card-name"
              value={card.description}
              onChange={(description) => changeIn(index, { description })}
              placeholder="Year, set, player, number, variation"
              ariaLabel={`New card ${index + 1} name`}
            />
            <input
              className="in purchase-card-price"
              value={card.price}
              onChange={(e) => changeIn(index, { price: e.target.value })}
              placeholder="Value"
              inputMode="decimal"
              aria-label={`New card ${index + 1} value`}
            />
            <button
              className="btn2"
              onClick={() => setCardsIn(typedCardsIn.filter((_, i) => i !== index))}
              disabled={cardsIn.length === 1}
              aria-label={`Remove new card ${index + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
        <button className="btn2" onClick={() => setCardsIn([...typedCardsIn, { ...BLANK_IN }])}>
          + Add a new card
        </button>

        <div className="lbl trade-section">Cash on top?</div>
        <div className="trade-choices" role="group" aria-label="Cash on top?">
          {DIRECTIONS.map(({ value, label }) => (
            <button
              key={value}
              className={direction === value ? "btn" : "btn2"}
              aria-pressed={direction === value}
              onClick={() => {
                setDirection(value);
                if (value === "none") setCash("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {direction === "none" ? null : (
          <div className="purchase-grid narrow">
            <label>
              <span className="lbl">
                {direction === "we_pay" ? "Cash we pay them" : "Cash they pay us"}
                {atShow ? (direction === "we_pay" ? ", from the box" : ", into the box") : ""}
              </span>
              <input
                className="in"
                value={cash}
                onChange={(e) => setCash(e.target.value)}
                placeholder="$0.00"
                inputMode="decimal"
              />
            </label>
            {atShow ? null : (
              <label>
                <span className="lbl">How it&apos;s paid</span>
                <select
                  className="in"
                  value={cashMethod}
                  onChange={(e) => setCashMethod(e.target.value as PaymentMethod)}
                >
                  {[...CASH_METHODS, ...accountsToPayWith()].map((method) => (
                    <option key={method} value={method}>
                      {paymentName(method, PAYMENT_LABELS)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {atShow || !isTaxed ? null : (
          <>
            <div className="lbl trade-section">Who did we trade with? *</div>
            <div className="trade-choices" role="group" aria-label="Who did we trade with?">
              {TRADERS.map((trader) => (
                <button
                  key={trader.label}
                  className={toReseller === trader.toReseller ? "btn" : "btn2"}
                  aria-pressed={toReseller === trader.toReseller}
                  onClick={() => setToReseller(trader.toReseller)}
                >
                  {trader.label}
                </button>
              ))}
            </div>
            {toReseller ? <div className="lbl">No sales tax. Keep a copy of their resale certificate.</div> : null}
          </>
        )}

        {preview.canSave ? (
          <p role="status" className="trade-result">
            {describeTrade(trade, preview, atShow?.hideCosts)}
          </p>
        ) : null}

        {atShow?.hideCosts ? null : (
          <>
            <div className="lbl">{canPost ? "What the app will post" : "What the approver will be asked to post"}</div>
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
          </>
        )}

        {preview.problems.map((problem) => (
          <div key={problem} role="alert" className="purchase-error">
            {problem}
          </div>
        ))}
        {serverError ? (
          <div role="alert" className="purchase-error">
            {serverError}
          </div>
        ) : null}

        {changing && preview.canSave ? changing.note(cashOnTopCents(trade) ?? 0) : null}
        <div className="purchase-actions">
          <button className="btn2" onClick={atShow?.clear ?? close}>
            {atShow?.clear ? "Clear this trade" : "Cancel"}
          </button>
          <button
            className="btn"
            hidden={!can("buy")}
            disabled={!preview.canSave || storeMissing || saving}
            onClick={save}
          >
            {saving ? "Saving…" : changing ? "Save the change" : canPost ? "Save and post trade" : "Save trade"}
          </button>
        </div>
        {storeMissing ? <div className="lbl purchase-hint">Type the vendor to save.</div> : null}
      </div>
    </Overlay>
  );
}
