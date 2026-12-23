/**
 * Before cards leave us (sold, traded, sent off, put in a Whatnot show…): which of them are live on eBay, in one
 * warning with the way to each listing (#231, step 1). It never blocks the sale: the buyer is standing there.
 */

import { useLoad } from "../../bookkeeping/useLoad";
import { loadListedNow } from "../../sabo/stillLiveApi";

export function LiveOnEbayWarning({ cardIds }: { cardIds: number[] }) {
  const { data } = useLoad(async () => (cardIds.length ? await loadListedNow(cardIds) : []), cardIds.join());
  // While the next answer is on its way, the last one may still name a card that was taken out.
  const live = Array.isArray(data) ? data.filter((card) => cardIds.includes(card.card_id)) : [];
  if (!live.length) return null;
  return (
    <div role="alert" className="purchase-warning">
      {live.map((card) => (
        <div key={card.card_id}>
          <b>{card.serial}</b>: {card.say}{" "}
          <a href={card.link} target="_blank" rel="noreferrer">
            Open it on eBay ↗
          </a>
        </div>
      ))}
    </div>
  );
}
