/**
 * Cards that sat unsold too long, one purchase at a time (#264), each card with how long we've had it and one short
 * suggestion. Sabo only suggests: prices, shows and listings are changed in Inventory as usual.
 */

import { useState } from "react";
import { useLoad } from "../bookkeeping/useLoad";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { loadSatTooLong, type SatPurchase } from "./satTooLongApi";

export function SatTooLong() {
  const list = useLoad(loadSatTooLong);
  useCardSaved(list.reload);
  if (list.error) return <div className="sbWhat">{list.error}</div>;
  if (!list.data) return <div className="sbWhat">Loading…</div>;
  if (list.data.length === 0) return <div className="sbWhat">No card has sat unsold too long.</div>;
  const cheap = list.data.filter((purchase) => purchase.cheap);
  const cheapCards = cheap.reduce((sum, purchase) => sum + purchase.cards, 0);
  return (
    <div>
      <ul className="sbList">
        {list.data
          .filter((purchase) => !purchase.cheap)
          .map((purchase) => (
            <Purchase key={`${purchase.purchase_date} ${purchase.lot}`} purchase={purchase} />
          ))}
      </ul>
      {cheapCards ? (
        <div className="sbWhat">
          {cheapCards === 1 ? "1 cheap card has" : `${cheapCards} cheap cards have`} sat too long as well. Sabo says
          those once a week, on Mondays.
        </div>
      ) : null}
      {cheap.length ? (
        <ul className="sbList">
          {cheap.map((purchase) => (
            <Purchase key={`${purchase.purchase_date} ${purchase.lot}`} purchase={purchase} />
          ))}
        </ul>
      ) : null}
      <div className="sbWhat">
        To act on them, use Inventory: change prices in bulk, add them to a show, or list them on eBay.
      </div>
    </div>
  );
}

function Purchase({ purchase }: { purchase: SatPurchase }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button className="btn2" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Show"} the cards
      </button>{" "}
      {purchase.words}
      {open ? (
        <table className="sbTable">
          <thead>
            <tr>
              <th>Card</th>
              <th>How long</th>
              <th>Price</th>
              <th>Sabo suggests</th>
            </tr>
          </thead>
          <tbody>
            {purchase.rows.map((card) => (
              <tr key={card.id} className="tr" {...cardLink({ id: card.id, title: card.description })}>
                <td>
                  <strong>{card.serial}</strong> {card.description}
                </td>
                <td>{card.owned}</td>
                <td>{formatCents(card.price_cents)}</td>
                <td>{card.suggestion}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </li>
  );
}
