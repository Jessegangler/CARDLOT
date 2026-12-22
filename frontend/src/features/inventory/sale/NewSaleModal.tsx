// Sell cards (flowchart B4 A): a buyer agrees in a DM and pays by PayPal, Venmo or Zelle, or pays cash in person.
// Buyer, cards by serial with a price each, shipping.
// Shows the invoice (price, shipping and Michigan tax on separate lines) to print or save as a PDF and send with the
// business payment link. Once the buyer has paid, "Paid: save the sale" books it: posted at once when Jesse saves it,
// a Draft for Jesse otherwise.
// The rules live in saleLogic.ts; the requests in saleApi.ts (BACKEND notes there).

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import { splitNote } from "../consignment/consignmentLogic";
import "../inventory.css";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { NameBox } from "../suggest/FormBoxes";
import { buildDirectSaleRequest, findCard, postDirectSale } from "./saleApi";
import { SALE_PAYMENT_LABELS, buildSalePreview, type PileCards, type SaleCard, type SalePayment } from "./saleLogic";

const PAYMENTS: SalePayment[] = ["show_cash", "paypal", "venmo", "zelle"];

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

export function NewSaleModal({ v }: ViewProps) {
  useEscapeToClose(v.closeSale);
  const [buyerName, setBuyerName] = useState("");
  const [buyerState, setBuyerState] = useState("MI");
  const [date, setDate] = useState(todayLocal);
  const [cards, setCards] = useState<SaleCard[]>([]);
  const [fromPile, setFromPile] = useState<PileCards | null>(null);
  const [serial, setSerial] = useState("");
  const [shipping, setShipping] = useState("");
  const [payment, setPayment] = useState<SalePayment>("paypal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const input = { buyerName, buyerState, cards, fromPile, shipping };
  const preview = buildSalePreview(input);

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

  const changePrice = (index: number, price: string) =>
    setCards(cards.map((each, i) => (i === index ? { ...each, price } : each)));

  const addCard = () =>
    run(async () => {
      const found = await findCard(serial);
      if (found.status === "sold") throw new ApiError(`${found.serial} is already sold.`, 0);
      if (found.status === "with_seller")
        throw new ApiError(`${found.serial} is with ${found.consignment?.name}, who sells it for us.`, 0);
      if (cards.some((card) => card.cardId === found.id)) throw new ApiError(`${found.serial} is already added.`, 0);
      const { id, serial: number, description, consignment, lowest_price_cents } = found;
      const added = { cardId: id, serial: number, description, consignment, lowest_price_cents, price: "" };
      setCards([...cards, added]);
      setSerial("");
    });

  const save = () =>
    run(async () => {
      await postDirectSale(buildDirectSaleRequest(input, payment, date, v.role === "approver"));
      v.saveSale(buyerName.trim(), formatCents(preview.totalCents));
    });

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Sell to a buyer</h2>
          <button className="btn2" onClick={v.closeSale} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="purchase-grid">
          <NameBox
            kind="buyer"
            label="Buyer *"
            value={buyerName}
            onChange={setBuyerName}
            placeholder="Name or handle"
          />
          <label>
            <span className="lbl">Buyer's state *</span>
            <input
              className="in"
              value={buyerState}
              onChange={(e) => setBuyerState(e.target.value)}
              maxLength={2}
              placeholder="MI"
            />
          </label>
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        <div className="purchase-card-row">
          <input
            className="in purchase-card-name"
            value={serial}
            onChange={(e) => setSerial(e.target.value)}
            placeholder="Serial, e.g. CL-000412"
            aria-label="Serial"
          />
          <button className="btn2" disabled={serial.trim() === "" || busy} onClick={addCard}>
            Add card
          </button>
          {fromPile ? null : (
            <button className="btn2" onClick={() => setFromPile({ count: "", price: "", description: "" })}>
              From the low-value pile
            </button>
          )}
        </div>
        {fromPile ? (
          <div className="purchase-card-row">
            <input
              className="in purchase-card-price"
              value={fromPile.count}
              onChange={(e) => setFromPile({ ...fromPile, count: e.target.value })}
              placeholder="How many"
              aria-label="How many low-value cards"
            />
            <input
              className="in purchase-card-name"
              value={fromPile.description}
              onChange={(e) => setFromPile({ ...fromPile, description: e.target.value })}
              placeholder="Low-value cards (a name if you like)"
              aria-label="Name for the low-value cards"
            />
            <input
              className="in purchase-card-price"
              value={fromPile.price}
              onChange={(e) => setFromPile({ ...fromPile, price: e.target.value })}
              placeholder="For all"
              aria-label="Price for all the low-value cards"
            />
            <button className="btn2" aria-label="Remove the low-value cards" onClick={() => setFromPile(null)}>
              ✕
            </button>
          </div>
        ) : null}
        {cards.map((card, index) => (
          <div key={card.cardId} className="purchase-card-row">
            <span className="purchase-card-name">
              {card.serial} {card.description}
              {card.consignment ? (
                <small className="sale-owner">{splitNote(card, parseDollarsToCents(card.price))}</small>
              ) : null}
            </span>
            <input
              className="in purchase-card-price"
              value={card.price}
              onChange={(e) => changePrice(index, e.target.value)}
              placeholder="Price"
              aria-label={`${card.serial} price`}
            />
            <button
              className="btn2"
              aria-label={`Remove ${card.serial}`}
              onClick={() => setCards(cards.filter((each) => each.cardId !== card.cardId))}
            >
              ✕
            </button>
          </div>
        ))}

        <div className="purchase-grid narrow">
          <label>
            <span className="lbl">Shipping charged</span>
            <input className="in" value={shipping} onChange={(e) => setShipping(e.target.value)} placeholder="$0.00" />
          </label>
          <label>
            <span className="lbl">Buyer pays with *</span>
            <select className="in" value={payment} onChange={(e) => setPayment(e.target.value as SalePayment)}>
              {PAYMENTS.map((each) => (
                <option key={each} value={each}>
                  {SALE_PAYMENT_LABELS[each]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="sale-invoice">
          <div className="sale-invoice-head">
            <b>CARDLOT LLC</b>
            <span>Invoice · {date}</span>
          </div>
          <div className="sale-invoice-note">Bill to: {buyerName.trim() || "—"}</div>
          <table className="purchase-lines">
            <tbody>
              {preview.invoice.map((line, index) => (
                <tr key={index}>
                  <td>{line.label}</td>
                  <td className="amount">{formatCents(line.cents)}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <b>Total</b>
                </td>
                <td className="amount">
                  <b>{formatCents(preview.totalCents)}</b>
                </td>
              </tr>
            </tbody>
          </table>
          <div className="sale-invoice-note">
            {payment === "show_cash"
              ? "Paid in cash."
              : `Pay with ${SALE_PAYMENT_LABELS[payment]}, using the business payment link only.`}
          </div>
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
          <button className="btn2" onClick={v.closeSale}>
            Cancel
          </button>
          <button className="btn2" disabled={!preview.canSave} onClick={() => window.print()}>
            Print or save invoice
          </button>
          <button className="btn" disabled={!preview.canSave || busy} onClick={save}>
            {busy ? "Saving…" : "Paid: save the sale"}
          </button>
        </div>
      </div>
    </div>
  );
}
