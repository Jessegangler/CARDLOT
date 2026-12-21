// Trade screen (flowchart page B1, section D: trade-in at a store for credit).
// Pick our cards going out and the credit given for each, add the new cards coming in, enter any cash paid on top.
// The rules live in tradeLogic.ts; the request lives in tradeApi.ts.
// BACKEND (B1 D): POST /api/bookkeeping/events/trade needs each outgoing card's id, and there is no endpoint yet to
// find a card by its serial number. Until there is, the screen checks the trade but Save stays off.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import "../inventory.css";
import { formatCents, type PurchaseCardInput } from "../purchase/purchaseLogic";
import { buildTradePreview, type TradedCardInput } from "./tradeLogic";

const BLANK_OUT: TradedCardInput = { serial: "", credit: "" };
const BLANK_IN: PurchaseCardInput = { description: "", price: "" };
/** Off until the server can look a card up by serial (see the BACKEND note above). */
const CARD_LOOKUP_READY = false;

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

  const preview = buildTradePreview({ cardsOut, cardsIn, cashPaid });
  const storeMissing = store.trim() === "";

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
          <label>
            <span className="lbl">Store *</span>
            <input className="in" value={store} onChange={(e) => setStore(e.target.value)} placeholder="Shop name" />
          </label>
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        <div className="lbl">Our cards going out</div>
        {cardsOut.map((card, index) => (
          <div key={index} className="purchase-card-row">
            <input
              className="in purchase-card-name"
              value={card.serial}
              onChange={(e) => changeOut(index, { serial: e.target.value })}
              placeholder="Serial number, e.g. CL-000412"
              aria-label={`Our card ${index + 1} serial`}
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
            <input
              className="in purchase-card-name"
              value={card.description}
              onChange={(e) => changeIn(index, { description: e.target.value })}
              placeholder="Year, set, player, number, variation"
              aria-label={`New card ${index + 1} name`}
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
        {!CARD_LOOKUP_READY && preview.canSave && !storeMissing ? (
          <div className="purchase-warning">
            The trade checks out. Saving needs the server to find our cards by serial number, which is not built yet.
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeTrade}>
            Cancel
          </button>
          <button className="btn" disabled={!CARD_LOOKUP_READY || !preview.canSave || storeMissing}>
            Save trade
          </button>
        </div>
        {storeMissing ? <div className="lbl purchase-hint">Type the store to save.</div> : null}
      </div>
    </div>
  );
}
