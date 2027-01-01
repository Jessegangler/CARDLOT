// Several listings with one click: a person ticks each card once its listing looks right, and the button puts them up
// one after another. What eBay refuses is named, and the rest goes through.

import { useState, type RefObject } from "react";

/** Each card's own listing, as its form stands now. Gives back why it didn't go up, or "". */
export type Listers = RefObject<Map<number, () => Promise<string>>>;

export interface TickedCard {
  id: number;
  serial: string;
}

interface ListManyProps {
  ticked: TickedCard[];
  listers: Listers;
  /** Called when all were tried. */
  onDone: () => void;
}

export function ListMany({ ticked, listers, onDone }: ListManyProps) {
  const [now, setNow] = useState(""); // what it is doing, or ""
  const [listed, setListed] = useState<number | null>(null);
  const [refused, setRefused] = useState<string[]>([]);

  const listAll = async () => {
    const problems: string[] = [];
    setRefused([]);
    setListed(null);
    for (const [index, card] of ticked.entries()) {
      setNow(`Listing ${index + 1} of ${ticked.length}…`);
      const why = (await listers.current.get(card.id)?.()) ?? "It isn't on this page any more.";
      if (why) problems.push(`${card.serial}: ${why}`);
    }
    setListed(ticked.length - problems.length);
    setRefused(problems);
    setNow("");
    onDone();
  };

  if (!ticked.length && listed === null) return null;
  return (
    <div className="saboSeller-many">
      {ticked.length ? (
        <button className="btn" disabled={now !== ""} onClick={listAll}>
          {now || `List the ${ticked.length === 1 ? "ticked card" : `${ticked.length} ticked cards`}`}
        </button>
      ) : null}
      {listed === null ? null : <span role="status">{listed === 1 ? "1 card is" : `${listed} cards are`} listed.</span>}
      {refused.length ? (
        <div role="alert" className="purchase-error">
          {refused.length === 1 ? "This one didn't go up:" : "These didn't go up:"}
          <ul>
            {refused.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
