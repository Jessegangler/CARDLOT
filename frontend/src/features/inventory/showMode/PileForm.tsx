// Low-value cards in a sale, by count: "500 for $10". A card that isn't in CARDLOT comes out of the same pile, as one card
// with a name if someone types one.

import { useState } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadLowValueCards, type LowValueCards, type PileId } from "../lowValue/lowValueApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { pileCard, type SaleCard } from "./saleLogic";

interface PileFormProps {
  /** Changes when a sale went through, so the pile is counted again. */
  soldCount: number;
  onAdd: (cards: SaleCard) => void;
}

export function PileForm({ soldCount, onAdd }: PileFormProps) {
  const [count, setCount] = useState("");
  const [name, setName] = useState("");
  const [pileId, setPileId] = useState<PileId>(null);
  // Only for the costs on the screen. Without it the sale still goes through, and the server works them out.
  const pile: Pick<LowValueCards, "cards" | "cost_cents" | "piles"> = useLoad(loadLowValueCards, String(soldCount))
    .data ?? { cards: 0, cost_cents: 0 };
  const namedPiles = pile.piles ?? [];
  const picked = namedPiles.find((each) => each.id === pileId) ?? null;
  const cards = count.trim() ? parseCards(count) : name.trim() ? 1 : null;
  const add = () => {
    if (cards === null) return;
    onAdd(pileCard(picked ?? pile, cards, name, null, picked));
    setCount("");
    setName("");
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <span className="lbl">Low-value cards, or a card that isn&apos;t in CARDLOT</span>
      {namedPiles.length ? (
        <select
          className="in"
          aria-label="Which pile"
          value={pileId ?? ""}
          onChange={(e) => setPileId(Number(e.target.value) || null)}
        >
          <option value="">Without a pile name</option>
          {namedPiles.map((each) => (
            <option key={each.id} value={each.id}>
              {each.name} ({each.cards.toLocaleString("en-US")} left)
            </option>
          ))}
        </select>
      ) : null}
      <div className="show-mode-row">
        <input
          className="in show-mode-count"
          value={count}
          onChange={(e) => setCount(e.target.value)}
          placeholder="How many"
          inputMode="numeric"
          aria-label="How many low-value cards"
        />
        <input
          className="in"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name, if you want one"
          maxLength={200}
          aria-label="Name of the low-value cards"
        />
        <button className="btn2" disabled={cards === null}>
          Add
        </button>
      </div>
    </form>
  );
}
