// Sell cards (flowchart B4 A): a buyer agrees in a DM and pays by PayPal, Venmo or Zelle, or pays cash in person.
// Buyer, cards by serial with a price each, shipping.
// Shows the invoice (price, shipping and Michigan tax on separate lines) to print or save as a PDF and send with the
// business payment link. Once the buyer has paid, "Paid: save the sale" books it: posted at once when Jesse saves it,
// a Draft for Jesse otherwise.
// The rules live in saleLogic.ts; the requests in saleApi.ts (BACKEND notes there).

import { useState } from "react";
import { cardLink } from "../cards/cardLink";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import { splitNote } from "../consignment/consignmentLogic";
import "../inventory.css";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { NameBox } from "../suggest/FormBoxes";
import { useLoad } from "../../bookkeeping/useLoad";
import { CardPicker } from "../cards/CardPicker";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import { loadCard, type CardRow } from "../cards/cardsApi";
import {
  buildDirectSaleRequest,
  cancelWaiting,
  loadWaiting,
  markWaitingPaid,
  postDirectSale,
  saveWaiting,
  type WaitingSale,
} from "./saleApi";
import {
  SALE_PAYMENT_LABELS,
  buildSalePreview,
  saleCardOf,
  sellableCards,
  type PileCards,
  type SaleCard,
  type SalePayment,
} from "./saleLogic";

const PAYMENTS: SalePayment[] = ["show_cash", "paypal", "venmo", "zelle"];

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** "today", "1 day", "3 days": how long a sale has waited. */
function daysSince(created: string, now: number): string {
  const days = Math.floor((now - new Date(created).getTime()) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "1 day" : `${days} days`;
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

export function NewSaleModal({ v }: ViewProps) {
  useEscapeToClose(v.closeSale);
  const [buyerName, setBuyerName] = useState("");
  const [buyerState, setBuyerState] = useState("MI");
  const [date, setDate] = useState(todayLocal);
  // Cards ticked in the inventory table come in filled in; the ones that can't be sold are named once.
  const [ticked] = useState(() => sellableCards((v.saleCards ?? []) as CardRow[]));
  const [cards, setCards] = useState<SaleCard[]>(ticked.cards);
  const [fromPile, setFromPile] = useState<PileCards | null>(null);
  const [shipping, setShipping] = useState("");
  const [payment, setPayment] = useState<SalePayment>("paypal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The sale waiting for payment that is open here, if any (#272, part 4).
  const [opened, setOpened] = useState<WaitingSale | null>(null);
  const waitingList = useLoad(loadWaiting);
  const [now] = useState(() => Date.now());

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

  const addCard = (card: CardRow) => {
    if (!cards.some((each) => each.cardId === card.id)) setCards([...cards, saleCardOf(card)]);
  };

  const save = () =>
    run(async () => {
      // An opened waiting sale is saved as it is on screen first, so what is booked is what was shown.
      if (opened) await markWaitingPaid((await saveWaiting(input, payment, opened)).id, date);
      else await postDirectSale(buildDirectSaleRequest(input, payment, date, v.role === "approver"));
      v.saveSale(buyerName.trim(), formatCents(preview.totalCents));
    });

  const saveAsWaiting = () =>
    run(async () => {
      setOpened(await saveWaiting(input, payment, opened));
      waitingList.reload();
    });

  const openWaiting = (sale: WaitingSale) =>
    run(async () => {
      const found = await Promise.all(sale.cards.map((each) => loadCard(each.card_id)));
      setBuyerName(sale.buyer_name);
      setBuyerState(sale.buyer_state);
      setPayment(sale.payment_method);
      setShipping(sale.shipping_cents ? formatCents(sale.shipping_cents).replace("$", "") : "");
      setCards(
        found.map((card, index) => ({
          cardId: card.id,
          serial: card.serial,
          description: card.description,
          price: formatCents(sale.cards[index].price_cents).replace("$", ""),
          costCents: Math.floor(card.cost_cents / Math.max(card.group_count, 1)),
        })),
      );
      setFromPile(null); // a waiting sale can't hold these yet, so none may look like part of it
      setOpened(sale);
    });

  const cancelOpened = () =>
    run(async () => {
      if (!opened) return;
      await cancelWaiting(opened.id);
      setOpened(null);
      setCards([]);
      setBuyerName("");
      waitingList.reload();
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

        {waitingList.data?.length ? (
          <div className="sale-waiting" aria-label="Waiting for payment">
            <span className="lbl">Waiting for payment</span>
            {waitingList.data.map((sale) => (
              <button
                key={sale.id}
                className={opened?.id === sale.id ? "btn" : "btn2"}
                disabled={busy}
                onClick={() => openWaiting(sale)}
              >
                {sale.buyer_name} · {formatCents(sale.total_cents)} · {daysSince(sale.created_at, now)}
                {sale.gone.length ? ` · ${sale.gone.join(", ")} sold elsewhere` : ""}
              </button>
            ))}
          </div>
        ) : null}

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

        {ticked.leftOut.length ? (
          <div role="status" className="sale-invoice-note">
            Left out, as they can't be sold now (sold, at the grader or lost): {ticked.leftOut.join(", ")}.
          </div>
        ) : null}
        <CardPicker label="Add a card" picked={cards.map((card) => card.cardId)} onPick={addCard} enterPicks />
        <div className="purchase-card-row">
          {fromPile || opened ? null : (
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
              <span {...cardLink({ id: card.cardId, title: card.description })}>
                {card.serial} {card.description}
              </span>
              {card.costCents !== undefined ? <span className="lbl"> · cost {formatCents(card.costCents)}</span> : null}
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

        <LiveOnEbayWarning cardIds={cards.map((card) => card.cardId)} />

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

        {fromPile ? (
          <div className="sale-invoice-note">
            A sale with low-value cards can&apos;t wait for payment yet: they would be left out. Save it once it&apos;s
            paid.
          </div>
        ) : null}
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
          {opened ? (
            <button className="btn2" disabled={busy} onClick={cancelOpened}>
              Cancel this sale
            </button>
          ) : null}
          <button className="btn2" disabled={!preview.canSave} onClick={() => window.print()}>
            Print or save invoice
          </button>
          <button className="btn2" disabled={!preview.canSave || busy || fromPile !== null} onClick={saveAsWaiting}>
            {opened ? "Save the changes, still waiting" : "Save, waiting for payment"}
          </button>
          <button className="btn" disabled={!preview.canSave || busy || Boolean(opened?.gone.length)} onClick={save}>
            {busy ? "Saving…" : "Paid: save the sale"}
          </button>
        </div>
      </div>
    </div>
  );
}
