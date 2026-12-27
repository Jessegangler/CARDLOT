// The low-value pile in the Inventory database: one row above the table that opens its own tab. It is not a card, so it
// stays out of the table's count, its CSV and every figure per card.

import { can } from "../../../lib/whoIsIn";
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
  const named = (pile.piles ?? []).filter((each) => !each.consignment); // someone else's cards aren't our stock
  if (pile.moves.length === 0 && named.length === 0) return "None counted yet. Add them";
  const all = [pile, ...named];
  const cards = all.reduce((sum, each) => sum + each.cards, 0);
  // Someone who may not see costs gets the count alone (#582).
  const cost = can("see_cost") ? `, ${formatCents(all.reduce((sum, each) => sum + (each.cost_cents ?? 0), 0))}` : "";
  const inPiles = named.length ? `, with ${named.length} named ${named.length === 1 ? "pile" : "piles"}` : "";
  return `${cards.toLocaleString("en-US")} left${cost}${inPiles}`;
}

async function lotText(name: string): Promise<string> {
  if (!can("see_cost")) return "";
  const lot = (await loadLots()).find((each) => each.lot === name);
  if (!lot?.low_value_cost_cents) return "";
  const cards = lot.low_value_cards === null ? "" : `${lot.low_value_cards.toLocaleString("en-US")} cards, `;
  return `${cards}${formatCents(lot.low_value_cost_cents)} of this lot's cost`;
}
