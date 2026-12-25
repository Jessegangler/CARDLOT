/**
 * The red bar on every page, card show mode too, while a card is sold on eBay and another way (#231, step 4). It stays
 * until someone settles it. Nothing is cancelled without a person's yes. CARDLOT then follows the order until eBay says
 * the buyer is refunded.
 */

import { useEffect, useState } from "react";
import { serverTime } from "../../lib/serverTime";
import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import {
  cancelOnEbay,
  keepEbayOrder,
  loadDoubleSales,
  sayCancelled,
  sayRefunded,
  type DoubleSale,
} from "./doubleSalesApi";
import "./doubleSale.css";

const LOOK_AGAIN_MS = 15_000;
const EBAY_ORDERS = "https://www.ebay.com/sh/ord/";
const MESSAGE =
  "I'm sorry, this card sold in person just before your order came through, so I can't send it. I've cancelled the " +
  "order and eBay is refunding you in full. Thank you for understanding.";

export function DoubleSaleAlert() {
  const { data, reload } = useLoad(loadDoubleSales);
  useEffect(() => {
    const timer = setInterval(() => document.hidden || reload(), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [reload]);

  if (!data?.open?.length) return null;
  return (
    <section className="double-sale" role="alert" aria-label="Sold twice">
      {data.open.map((sale) => (
        <OneSale
          key={sale.id}
          sale={sale}
          cancelsLastYear={data.cancels_last_year}
          canCancel={data.can_cancel}
          reload={reload}
        />
      ))}
    </section>
  );
}

interface OneSaleProps {
  sale: DoubleSale;
  cancelsLastYear: number;
  canCancel: boolean;
  reload: () => void;
}

function OneSale({ sale, cancelsLastYear, canCancel, reload }: OneSaleProps) {
  const [cancelling, setCancelling] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <div className="double-sale-one">
      <strong className="double-sale-title">
        SOLD TWICE: {sale.serial} {sale.description}
      </strong>
      <div>
        In CARDLOT it was {sale.where_sold}
        {sale.sold_by ? ` by ${sale.sold_by}` : ""}
        {sale.sold_at ? `, ${when(sale.sold_at)}` : ""}. eBay sold it too: order {sale.order_id}
        {sale.order_cents ? `, ${formatCents(sale.order_cents)}` : ""}
        {sale.ordered_at ? `, ${when(sale.ordered_at)}` : ""}.
      </div>
      {sale.cancel_problem ? (
        <div className="double-sale-problem">Cancelling on eBay ran into a problem: {sale.cancel_problem}</div>
      ) : null}
      {sale.cancelled_at ? (
        <Refund sale={sale} busy={busy} onRefunded={() => void run(() => sayRefunded(sale.id), reload)} />
      ) : cancelling ? (
        <CancelOrder
          sale={sale}
          cancelsLastYear={cancelsLastYear}
          canCancel={canCancel}
          onCancel={() => void run(() => cancelOnEbay(sale.id), reload)}
          busy={busy}
          onCancelled={() => void run(() => sayCancelled(sale.id), reload)}
          onBack={() => setCancelling(false)}
        />
      ) : (
        <div className="double-sale-buttons">
          <button className="btn" hidden={!can("refund")} onClick={() => setCancelling(true)}>
            Cancel and refund the eBay order
          </button>
          <button
            className="btn2"
            hidden={!can("list_on_ebay")}
            disabled={busy}
            onClick={() => void run(() => keepEbayOrder(sale.id), reload)}
          >
            We still have the card: keep the eBay order
          </button>
        </div>
      )}
      {error ? <div className="double-sale-problem">{error}</div> : null}
    </div>
  );
}

interface CancelOrderProps {
  sale: DoubleSale;
  cancelsLastYear: number;
  canCancel: boolean;
  busy: boolean;
  onCancel: () => void;
  onCancelled: () => void;
  onBack: () => void;
}

/** What will happen, then a yes. The steps for eBay's own page are there when CARDLOT can't do it, or just failed. */
function CancelOrder(props: CancelOrderProps) {
  const { sale, cancelsLastYear, canCancel, busy, onCancel, onCancelled, onBack } = props;
  const [byHand, setByHand] = useState(false);
  return (
    <div className="double-sale-steps">
      {sale.other_cards ? (
        <strong>
          This order has {sale.other_cards} more {sale.other_cards === 1 ? "card" : "cards"}. Cancelling it cancels
          everything in it.
        </strong>
      ) : null}
      <div>
        The buyer gets {sale.order_cents ? `the full ${formatCents(sale.order_cents)}` : "everything"} back, for the
        whole order. A cancelled order can&apos;t be brought back. The reason eBay gets is out of stock, which can count
        as a defect on our seller account. Cancelled for this in the last 12 months, by our own count: {cancelsLastYear}
        .
      </div>
      <BuyerMessage />
      {!canCancel || byHand || sale.cancel_problem ? <StepsOnEbay sale={sale} /> : null}
      <div className="double-sale-buttons">
        {canCancel ? (
          <button className="btn" disabled={busy} onClick={onCancel}>
            {busy ? "Asking eBay…" : `Yes, cancel and refund order ${sale.order_id}`}
          </button>
        ) : null}
        {!canCancel || byHand || sale.cancel_problem ? (
          <button className={canCancel ? "btn2" : "btn"} disabled={busy} onClick={onCancelled}>
            I cancelled it on eBay
          </button>
        ) : (
          <button className="btn2" disabled={busy} onClick={() => setByHand(true)}>
            Do it on eBay&apos;s page instead
          </button>
        )}
        <button className="btn2" disabled={busy} onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}

function StepsOnEbay({ sale }: { sale: DoubleSale }) {
  return (
    <ol>
      <li>
        <OrdersLink /> and find order <b>{sale.order_id}</b>.
      </li>
      <li>More actions, Cancel order. The reason is out of stock: eBay forbids picking another one.</li>
      <li>
        If eBay asks &quot;Relist item?&quot;, pick <b>No</b>. Otherwise it puts the card up for sale again.
      </li>
    </ol>
  );
}

function OrdersLink() {
  return (
    <a href={EBAY_ORDERS} target="_blank" rel="noreferrer">
      Open our eBay orders ↗
    </a>
  );
}

/** To copy: eBay's Message API can't tie a message to an order, so a person sends it from the order. */
function BuyerMessage() {
  const [message, setMessage] = useState(MESSAGE);
  const [copied, setCopied] = useState("");
  const copy = () => {
    // Browsers only allow copying on a secure address, which a phone on the shop's own network may not have.
    if (!navigator.clipboard) return setCopied("Select the message and copy it by hand.");
    navigator.clipboard.writeText(message).then(
      () => setCopied("Copied."),
      () => setCopied("Select the message and copy it by hand."),
    );
  };
  return (
    <>
      <label>
        Message to the buyer. Send it from the order on eBay, once it is cancelled:
        <textarea className="in" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
      </label>
      <div className="double-sale-buttons">
        <button className="btn2" onClick={copy}>
          Copy the message
        </button>
        <span role="status">{copied}</span>
      </div>
    </>
  );
}

function Refund({ sale, busy, onRefunded }: { sale: DoubleSale; busy: boolean; onRefunded: () => void }) {
  return (
    <div className="double-sale-steps">
      <div>
        {sale.refund_failed ? (
          <strong>The refund failed on eBay. Open the order and send it again.</strong>
        ) : (
          "Cancelled. Waiting for eBay to say the buyer is refunded."
        )}{" "}
        <OrdersLink />
      </div>
      <BuyerMessage />
      {sale.can_tick_refund ? (
        <div className="double-sale-buttons">
          <button className="btn2" disabled={busy} onClick={onRefunded}>
            eBay shows the buyer is refunded
          </button>
        </div>
      ) : null}
    </div>
  );
}

function when(iso: string): string {
  return serverTime(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
