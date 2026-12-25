/**
 * "Sold on eBay" on a card's page (#231, step 5), for whoever sees eBay's email: it locks the card until the payout, as
 * when CARDLOT hears it from eBay itself. Works without eBay connected. On a card that already left another way it
 * raises the "Sold twice" alert.
 */

import { uses } from "../../../lib/features";
import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction } from "../../bookkeeping/useLoad";
import type { CardRecord } from "./cardEditLogic";
import { freeFromEbayOrder, markSoldOnEbay } from "./cardsApi";

interface Props {
  card: CardRecord;
  onChanged: (changes: Partial<CardRecord>) => void;
}

export function SoldOnEbay({ card, onChanged }: Props) {
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState("");
  const { busy, error, run } = useAction();
  if (card.group_count > 1) return null; // eBay sells one copy, and the payout takes it out

  // A listed card can still sell there, so it keeps this until it is off eBay.
  if (!uses("ebay") && !card.sold_on_ebay && card.status !== "listed") return null;

  const save = () =>
    run(async () => {
      onChanged(await markSoldOnEbay(card.id, order.trim()));
      setOpen(false);
      setOrder("");
    });

  return (
    <div className="card-field">
      <span className="lbl">Sold on eBay</span>
      {card.sold_on_ebay ? (
        <span className="card-field-value">
          Order {card.ebay_order_id}, waiting for the payout.{" "}
          <button
            hidden={!can("refund")}
            className="btn2"
            disabled={busy}
            onClick={() => void run(async () => onChanged(await freeFromEbayOrder(card.id)))}
          >
            That order was cancelled
          </button>
        </span>
      ) : open ? (
        <>
          <input
            className="in"
            aria-label="eBay order number"
            placeholder="Order number, such as 12-34567-89012"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          />
          <button className="btn" disabled={busy || !order.trim()} onClick={() => void save()}>
            Save
          </button>
        </>
      ) : (
        <span className="card-field-value">
          <button className="btn2" hidden={!can("sell")} onClick={() => setOpen(true)}>
            {card.status === "hold" || card.status === "listed" ? "It sold on eBay" : "eBay sold it too"}
          </button>
        </span>
      )}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}
