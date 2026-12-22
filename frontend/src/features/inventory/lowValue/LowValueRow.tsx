// The low-value pile in the Inventory database: one row above the table that opens its own tab. It is not a card, so it
// stays out of the table's count, its CSV and every figure per card.

import { useLoad } from "../../bookkeeping/useLoad";
import { loadLots } from "../../performance/performanceApi";
import { formatCents } from "../purchase/purchaseLogic";
import "./lowValue.css";
import { loadLowValueCards } from "./lowValueApi";

interface LowValueRowProps {
  /** Only this lot's part. "" is the whole pile. */
  lot: string;
  /** Goes up when the inventory changed, so it loads again. */
  changes: number;
  open: () => void;
}

export function LowValueRow({ lot, changes, open }: LowValueRowProps) {
  const text = useLoad(() => (lot ? lotText(lot) : pileText()), `${lot} ${changes}`);
  if (!text.data) return null;
  return (
    <button className="low-value-row" onClick={open}>
      <b>Low-value cards</b>
      <span>{text.data}</span>
    </button>
  );
}

async function pileText(): Promise<string> {
  const pile = await loadLowValueCards();
  if (pile.moves.length === 0) return "None counted yet. Add them";
  return `${pile.cards.toLocaleString("en-US")} left, ${formatCents(pile.cost_cents)}`;
}

async function lotText(name: string): Promise<string> {
  const lot = (await loadLots()).find((each) => each.lot === name);
  if (!lot?.low_value_cost_cents) return "";
  const cards = lot.low_value_cards === null ? "" : `${lot.low_value_cards.toLocaleString("en-US")} cards, `;
  return `${cards}${formatCents(lot.low_value_cost_cents)} of this lot's cost`;
}
