// The cards of the lots highlighted in the Lot tracker: one list per lot that folds open and shut. "Open these cards"
// stacks the lists; "Compare lots" puts them side by side. Clicking a card opens Card details.

import { useState } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { dayLabel } from "../../performance/dateRange";
import { paybackPercent, stillToRecover } from "../../performance/lotLogic";
import type { Lot } from "../../performance/performanceApi";
import { money } from "../../performance/salesLogic";
import { CardDetails } from "../cards/CardDetails";
import { sportIcon } from "../cards/cardEditLogic";
import { STATUS_LABELS, costLabel } from "../cards/cardTableLogic";
import "../inventory.css";
import { loadLotCards } from "./lotCardsApi";
import type { LotCard } from "./lotCardsLogic";
import "./lots.css";

interface Props {
  lots: Lot[];
  compare: boolean;
  onClose: () => void;
  onCardSaved: () => void;
}

const cents = (amount: number) => money(amount, true);

export function LotCardsWindow({ lots, compare, onClose, onCardSaved }: Props) {
  const [openId, setOpenId] = useState<number | null>(null);
  const [saves, setSaves] = useState(0);
  const title = compare ? "Compare lots" : "Cards in these lots";
  const saved = () => {
    setSaves(saves + 1);
    onCardSaved();
  };
  return (
    <>
      <div className="purchase-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="card lot-window" role="dialog" aria-label={title}>
          <div className="purchase-head">
            <h2 className="h2">{title}</h2>
            <button className="btn2" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
          <div className={compare ? "lot-lists side-by-side" : "lot-lists"}>
            {lots.map((lot) => (
              <LotCards key={lot.lot} lot={lot} saves={saves} openCard={setOpenId} />
            ))}
          </div>
        </div>
      </div>
      {openId !== null ? (
        <CardDetails cardId={openId} onClose={() => setOpenId(null)} onSaved={saved} spotOf={() => null} />
      ) : null}
    </>
  );
}

/** `saves` goes up when a card is saved, so the list loads again. */
function LotCards({ lot, saves, openCard }: { lot: Lot; saves: number; openCard: (cardId: number) => void }) {
  const cards = useLoad(() => loadLotCards(lot.lot), `${lot.lot} ${saves}`);
  return (
    <details className="lot-list" open>
      <summary>
        <b>{lot.lot}</b> · {lot.cards_in_stock} here, {lot.cards_sold} sold
        {lot.cards_lost ? `, ${lot.cards_lost} lost` : ""}
      </summary>
      <LotFigures lot={lot} />
      {cards.error ? (
        <div role="alert" className="purchase-error">
          {cards.error}
        </div>
      ) : null}
      {cards.loading && !cards.data ? <div className="lbl">Loading…</div> : null}
      {cards.data ? <CardList cards={cards.data} openCard={openCard} /> : null}
    </details>
  );
}

function LotFigures({ lot }: { lot: Lot }) {
  const payback = paybackPercent(lot);
  const figures = [
    ["Bought", lot.bought_on ? dayLabel(lot.bought_on, true) : "—"],
    ["Cost", cents(lot.cost_cents)],
    ["Money back", cents(lot.received_cents)],
    ["Payback", payback === null ? "—" : `${payback}%`],
    ["To recover", cents(stillToRecover(lot))],
    ["Asking prices", cents(lot.listed_value_cents)],
  ];
  return (
    <dl className="lot-figures">
      {figures.map(([label, value]) => (
        <div key={label}>
          <dt className="lbl">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CardList({ cards, openCard }: { cards: LotCard[]; openCard: (cardId: number) => void }) {
  return (
    <div className="lot-cards">
      <table>
        <thead>
          <tr>
            <th>Card</th>
            <th>Status</th>
            <th className="amount">Cost</th>
            <th className="amount">Asking price</th>
            <th className="amount">Sold for</th>
            <th className="amount">Profit</th>
          </tr>
        </thead>
        <tbody>
          {cards.map(({ card, sold }) => (
            <tr key={card.id} className="tr" onClick={() => openCard(card.id)}>
              <td className="lot-card-name">
                {/* The row takes the click; the button is there for the keyboard. */}
                <button className="lot-card-open">
                  {card.sport ? `${sportIcon(card.sport)} ` : ""}
                  {card.description}
                </button>
                <div className="card-table-serial">{card.serial}</div>
              </td>
              <td>
                <span className={`chip card-status card-status-${card.status}`}>{STATUS_LABELS[card.status]}</span>
              </td>
              <td className="amount">{costLabel(card, cents)}</td>
              <td className="amount">{card.listed_price_cents === null ? "—" : cents(card.listed_price_cents)}</td>
              <td className="amount">{sold ? cents(sold.price_cents) : "—"}</td>
              <td className="amount">{sold ? cents(sold.profit_cents) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
