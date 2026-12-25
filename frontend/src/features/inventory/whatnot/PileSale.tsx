// Selling low-value cards by count during the stream (#376): which lot they came from, how many, and for how much. The
// server takes them out of the pile at once, and never more than there are.

import { useState, type FormEvent } from "react";
import { can } from "../../../lib/whoIsIn";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadLots } from "../../performance/performanceApi";
import { LotSelect } from "../lowValue/LotSelect";
import { loadLowValueCards } from "../lowValue/lowValueApi";
import { parseCards, takeOutNote, withLowValue } from "../lowValue/lowValueLogic";
import { parseDollarsToCents } from "../purchase/purchaseLogic";

interface PileSaleProps {
  busy: boolean;
  /** Changes with every sale, so what is left is asked for again. */
  sold: number;
  sell: (cards: number, cents: number, lot: string, after: () => void) => void;
}

export function PileSale({ busy, sold, sell }: PileSaleProps) {
  const pool = useLoad(loadLowValueCards, String(sold));
  const lots = useLoad(async () => (can("see_cost") ? loadLots() : []), String(sold));
  const [lot, setLot] = useState("");
  const [count, setCount] = useState("");
  const [price, setPrice] = useState("");
  const cards = parseCards(count);
  const cents = parseDollarsToCents(price);
  if (pool.error || lots.error) return <div className="purchase-error">{pool.error || lots.error}</div>;
  if (!pool.data || pool.data.cards === 0) return null;

  const from = withLowValue(lots.data ?? []);
  const picked = from.find((each) => each.lot === lot);
  const left = picked ? picked.low_value_cards : pool.data.cards;
  const tooMany = cards !== null && left !== null && cards > left;
  const note = takeOutNote(pool.data, cards);
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!cards || !cents) return;
    sell(cards, cents, lot, () => {
      setCount("");
      setPrice("");
    });
  };
  return (
    <form className="card stream-pile" onSubmit={save} aria-label="Sell from the low-value pile">
      <div className="lbl">Sell from the low-value pile</div>
      <div className="stream-buttons">
        <LotSelect label="From" none="Mixed, from several lots" lots={from} value={lot} onPick={setLot} />
        <label>
          <span className="lbl">How many</span>
          <input
            className="in"
            inputMode="numeric"
            value={count}
            onChange={(e) => setCount(e.target.value)}
            placeholder="25"
          />
        </label>
        <label>
          <span className="lbl">Sold for, all together</span>
          <input
            className="in"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="$0.00"
          />
        </label>
        <button className="btn" type="submit" disabled={busy || !cards || !cents || tooMany || !note.ok}>
          Sold from the pile
        </button>
      </div>
      <div className={tooMany ? "purchase-error" : "stream-note"}>
        {left === null ? "Nobody counted this lot's cards." : `${left.toLocaleString("en-US")} left.`}{" "}
        {tooMany ? "" : note.text}
      </div>
    </form>
  );
}
