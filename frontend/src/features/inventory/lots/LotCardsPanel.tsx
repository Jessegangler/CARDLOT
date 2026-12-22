// The cards of the lots highlighted in the Lot tracker, in a small see-through panel that floats over the page, so the
// lots behind it stay in view and in use. One list per lot, each scrolling by itself and folding open and shut.
// "Open these cards" stacks the lists; "Compare lots" puts them side by side. Clicking a card opens Card details.

import { useState } from "react";
import { useEscape } from "../../../lib/useEscape";
import { useLoad } from "../../bookkeeping/useLoad";
import { dayLabel } from "../../performance/dateRange";
import { costOnTop, paybackPercent, profitWithTheRest, stillToRecover } from "../../performance/lotLogic";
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

export function LotCardsPanel({ lots, compare, onClose, onCardSaved }: Props) {
  useEscape(true, onClose);
  const [openId, setOpenId] = useState<number | null>(null);
  const [saves, setSaves] = useState(0);
  const title = compare ? "Compare lots" : "Cards in these lots";
  const saved = () => {
    setSaves(saves + 1);
    onCardSaved();
  };
  return (
    <>
      {/* Keeps the last lots reachable: the page can scroll them clear of the panel. */}
      <div className="lot-panel-room" />
      <div className={compare ? "card lot-panel compare" : "card lot-panel"} role="dialog" aria-label={title}>
        <div className="purchase-head">
          <div className="lbl">{title}</div>
          <button className="chip lot-panel-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="lot-lists">
          {lots.map((lot) => (
            <LotCards key={lot.lot} lot={lot} saves={saves} openCard={setOpenId} />
          ))}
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
        {lot.cards_lost ? `, ${lot.cards_lost} lost or given away` : ""}
      </summary>
      <div className="lot-list-scroll">
        <LotFigures lot={lot} />
        {cards.error ? (
          <div role="alert" className="purchase-error">
            {cards.error}
          </div>
        ) : null}
        {cards.loading && !cards.data ? <div className="lbl">Loading…</div> : null}
        {cards.data ? <CardList cards={cards.data} openCard={openCard} /> : null}
      </div>
    </details>
  );
}

function LotFigures({ lot }: { lot: Lot }) {
  const payback = paybackPercent(lot);
  const figures = [
    ["Bought", lot.bought_on ? dayLabel(lot.bought_on, true) : "—"],
    ["Cost", cents(lot.cost_cents)],
    ...(lot.low_value_cost_cents ? [["In low-value cards", cents(lot.low_value_cost_cents)]] : []),
    ["Money back", cents(lot.received_cents)],
    ["Payback", payback === null ? "—" : `${payback}%`],
    ["To recover", cents(stillToRecover(lot))],
    ["Asking prices", cents(lot.listed_value_cents)],
    ...(lot.low_value_cost_cents
      ? [
          ["Low-value cards, worth about", cents(lot.low_value_worth_cents)],
          ["Profit with the rest, about", cents(profitWithTheRest(lot))],
        ]
      : []),
  ];
  const notes = [
    lot.part_of ? `Part of ${lot.part_of}, bought for ${cents(lot.part_of_bought_cents ?? 0)}.` : "",
    costOnTop(lot, cents),
    lot.paid_back_on
      ? `Earned back its cost on ${dayLabel(lot.paid_back_on, true)}. What still sells is profit, before fees.`
      : "",
    lot.low_value_cost_cents
      ? "The estimate counts the low-value cards at what others sold for, or at their cost, and the logged cards still here at their cost."
      : "",
  ].filter(Boolean);
  return (
    <>
      <dl className="lot-figures">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="lbl">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {notes.map((note) => (
        <div key={note} className="low-value-intro">
          {note}
        </div>
      ))}
    </>
  );
}

function CardList({ cards, openCard }: { cards: LotCard[]; openCard: (cardId: number) => void }) {
  return (
    <table className="lot-cards">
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
  );
}
