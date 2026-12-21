// Trade screen (flowchart page B1, section D: trade-in at a store for credit).
// Pick our cards going out and the credit given for each, add the new cards coming in, enter any cash paid on top.
// The rules live in tradeLogic.ts; the request lives in tradeApi.ts.
// Save looks up each outgoing card by serial, then posts to POST /api/bookkeeping/events/trade as a Draft.
// Several cards coming in are a lot named after the vendor and numbered, set on the cards once the trade is saved.
// BACKEND (B1 D): the store is typed text; `store_id` is null until a contacts lookup exists.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import "../inventory.css";
import { newLotFor } from "../purchase/purchaseApi";
import { countCards, formatCents, type PurchaseCardInput } from "../purchase/purchaseLogic";
import { putInLot } from "../cards/cardsApi";
import { CardSerialBox } from "../suggest/CardSerialBox";
import { NameBox, TitleBox } from "../suggest/FormBoxes";
import { buildTradeRequest, lookUpCardIds, postTrade } from "./tradeApi";
import { buildTradePreview, normaliseSerial, type TradedCardInput } from "./tradeLogic";

const BLANK_OUT: TradedCardInput = { serial: "", credit: "" };
const BLANK_IN: PurchaseCardInput = { description: "", price: "" };

/** Today's date on this device, as YYYY-MM-DD. */
function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function TradeModal({ v }: ViewProps) {
  const [store, setStore] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [cardsOut, setCardsOut] = useState<TradedCardInput[]>([{ ...BLANK_OUT }]);
  const [cardsIn, setCardsIn] = useState<PurchaseCardInput[]>([{ ...BLANK_IN }]);
  const [cashPaid, setCashPaid] = useState("");
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const preview = buildTradePreview({ cardsOut, cardsIn, cashPaid });
  const storeMissing = store.trim() === "";

  const save = async () => {
    setSaving(true);
    setServerError(null);
    try {
      const ids = await lookUpCardIds(cardsOut.map((card) => card.serial));
      const form = { cardsOut, cardsIn, cashPaid, entryDate: date, reference: `Trade at ${store.trim()}` };
      const lot = await newLotFor(store, countCards(cardsIn));
      const saved = await postTrade(buildTradeRequest(form, ids));
      let note = lot ? `The new cards are in the lot ${lot}.` : "";
      try {
        if (lot)
          await putInLot(
            saved.cards.map((card) => card.id),
            lot,
          );
      } catch {
        // The trade itself is saved, so saving again would book it twice.
        note = `The new cards did not go in the ${lot} lot: set it in Card details.`;
      }
      v.saveTrade(cardsOut.length, cardsIn.length, note);
    } catch (error) {
      // Keep the screen open; the server's words say which card or amount to fix.
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  const changeOut = (index: number, change: Partial<TradedCardInput>) =>
    setCardsOut(cardsOut.map((card, i) => (i === index ? { ...card, ...change } : card)));
  const changeIn = (index: number, change: Partial<PurchaseCardInput>) =>
    setCardsIn(cardsIn.map((card, i) => (i === index ? { ...card, ...change } : card)));

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Trade</h2>
          <button className="btn2" onClick={v.closeTrade} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="purchase-grid">
          <NameBox kind="vendor" label="Vendor *" value={store} onChange={setStore} placeholder="Who we traded with" />
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        <div className="lbl">Our cards going out</div>
        {cardsOut.map((card, index) => (
          <div key={index} className="purchase-card-row">
            <CardSerialBox
              className="purchase-card-name"
              value={card.serial}
              onChange={(serial) => changeOut(index, { serial })}
              taken={cardsOut.filter((_, i) => i !== index).map((other) => normaliseSerial(other.serial))}
              ariaLabel={`Our card ${index + 1} serial`}
            />
            <input
              className="in purchase-card-price"
              value={card.credit}
              onChange={(e) => changeOut(index, { credit: e.target.value })}
              placeholder="Credit given"
              aria-label={`Our card ${index + 1} credit`}
            />
            <button
              className="btn2"
              onClick={() => setCardsOut(cardsOut.filter((_, i) => i !== index))}
              disabled={cardsOut.length === 1}
              aria-label={`Remove our card ${index + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
        <button className="btn2" onClick={() => setCardsOut([...cardsOut, { ...BLANK_OUT }])}>
          + Add one of our cards
        </button>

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
              placeholder="Value (credit + cash)"
              aria-label={`New card ${index + 1} value`}
            />
            <button
              className="btn2"
              onClick={() => setCardsIn(cardsIn.filter((_, i) => i !== index))}
              disabled={cardsIn.length === 1}
              aria-label={`Remove new card ${index + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
        <button className="btn2" onClick={() => setCardsIn([...cardsIn, { ...BLANK_IN }])}>
          + Add a new card
        </button>

        <div className="purchase-grid narrow">
          <label>
            <span className="lbl">Cash paid on top</span>
            <input className="in" value={cashPaid} onChange={(e) => setCashPaid(e.target.value)} placeholder="$0.00" />
          </label>
        </div>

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
        <div className="lbl">
          Each of our cards also moves its cost from 1290 Card Inventory to 5000 Cost of Goods Sold.
        </div>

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

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeTrade}>
            Cancel
          </button>
          <button className="btn" disabled={!preview.canSave || storeMissing || saving} onClick={save}>
            {saving ? "Saving…" : "Save trade"}
          </button>
        </div>
        {storeMissing ? <div className="lbl purchase-hint">Type the vendor to save.</div> : null}
      </div>
    </div>
  );
}
