/** Cards that came back unsold after their eBay listing was ended for them, as from a Whatnot show (#231, step 2). */

import { can } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { formatCents } from "../inventory/purchase/purchaseLogic";
import { keepOffEbay, listAgain, loadToListAgain } from "./ebayHealthApi";

export function ListAgain() {
  const { data, reload } = useLoad(loadToListAgain);
  const { busy, error, run } = useAction();
  if (!data?.length) return null;
  return (
    <div>
      <div className="sbWhat">These came back unsold after their eBay listing was ended. List them again?</div>
      <ul className="sbList">
        {data.map((card) => (
          <li key={card.id}>
            <strong>{card.serial}</strong> {card.description}
            {card.price_cents === null ? "" : `, ${formatCents(card.price_cents)}`}{" "}
            <button
              className="btn"
              hidden={!can("list_on_ebay")}
              disabled={busy}
              onClick={() => void run(() => listAgain(card.id), reload)}
            >
              List it again on eBay
            </button>{" "}
            <button
              className="btn2"
              hidden={!can("list_on_ebay")}
              disabled={busy}
              onClick={() => void run(() => keepOffEbay(card.id), reload)}
            >
              No
            </button>
          </li>
        ))}
      </ul>
      {error ? <div role="alert">{error}</div> : null}
    </div>
  );
}
