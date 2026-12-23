/**
 * "See this card on eBay" on a card's page (#265): eBay's own search pages, for a person to look at. CARDLOT asks eBay
 * nothing, so it works without eBay connected.
 */

import { useLoad } from "../../bookkeeping/useLoad";
import { checkPrices } from "../saboSeller/saboSellerApi";

export function SeeOnEbay({ cardId }: { cardId: number }) {
  const check = useLoad(async () => (await checkPrices([cardId])).checks[0], String(cardId));
  if (!check.data) return null;
  return (
    <div className="card-field">
      <span className="lbl">Cards like this</span>
      <span className="card-field-value">
        <a href={check.data.listed_search_url} target="_blank" rel="noreferrer">
          See this card on eBay ↗
        </a>{" "}
        <a href={check.data.sold_search_url} target="_blank" rel="noreferrer">
          Sold ones ↗
        </a>
      </span>
    </div>
  );
}
