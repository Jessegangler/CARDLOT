// Picks one of our cards that can leave (on Hold or Listed) by typing its title, player or serial number. Trade,
// Grading and a card show use it.

import { useState } from "react";
import { ownerNote } from "../consignment/consignmentLogic";
import { formatCents } from "../purchase/purchaseLogic";
import { SuggestBox, type Suggestion } from "../suggest/SuggestBox";
import { loadCards, type CardRow } from "./cardsApi";
import { NO_FILTERS } from "./cardTableLogic";
import { FrontPicture } from "./FrontPicture";

const CARDS_OFFERED = 12;

interface CardSuggestion extends Suggestion {
  card: CardRow;
}

interface CardPickerProps {
  label: string;
  /** Cards already picked: not offered again. */
  picked: number[];
  onPick: (card: CardRow) => void;
  /** Enter adds the best match, for picking many cards fast. */
  enterPicks?: boolean;
  /** Leaves out cards we sell for someone else, which can only be sold or given back. */
  ownOnly?: boolean;
  /** A buyer can see the screen. */
  hideCosts?: boolean;
  /** Enter while nothing is typed. */
  onDone?: () => void;
}

export function CardPicker({ label, picked, onPick, enterPicks, ownOnly, hideCosts, onDone }: CardPickerProps) {
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  /** Enter came before the list did, as from a barcode scanner. */
  const pickTyped = async () => {
    const text = typed.trim();
    if (!text) return onDone?.();
    if (!enterPicks) return;
    const found = await findCards(text, picked, ownOnly).catch(() => null);
    if (found?.length === 1) {
      setTyped("");
      onPick(found[0].card);
    } else if (!found?.length) {
      setProblem(found ? `No card in stock matches "${text}".` : "Couldn't look that up. Try again.");
    }
  };
  return (
    <div>
      <SuggestBox<CardSuggestion>
        label={label}
        firstHighlighted={enterPicks}
        onEnter={() => void pickTyped()}
        placeholder="Type a title, player or serial number"
        listLabel="Matching cards"
        value={typed}
        onType={(text) => {
          setTyped(text);
          setProblem("");
        }}
        onPick={({ card }) => {
          setTyped("");
          onPick(card);
        }}
        load={(text) => findCards(text, picked, ownOnly, hideCosts)}
        loadKey={`${picked.join()} ${hideCosts}`}
      />
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
    </div>
  );
}

async function findCards(
  search: string,
  picked: number[],
  ownOnly = false,
  hideCosts = false,
): Promise<CardSuggestion[]> {
  const { items } = await loadCards({
    statuses: ["hold", "listed"],
    search,
    filters: NO_FILTERS,
    sort: { key: "description", ascending: true },
    limit: CARDS_OFFERED + picked.length,
  });
  return items
    .filter((card) => !picked.includes(card.id) && !(ownOnly && ownerNote(card)))
    .slice(0, CARDS_OFFERED)
    .map((card) => ({
      card,
      title: card.description,
      peek: { title: card.description, sport: card.sport },
      note: [
        card.serial,
        hideCosts ? "" : ownerNote(card) || `cost ${formatCents(card.cost_cents)}`,
        // Said before it is picked, so it isn't sold or traded twice (#272). A buyer at a show doesn't need the name.
        card.waiting_for ? (hideCosts ? "waiting for payment" : `waiting for payment from ${card.waiting_for}`) : "",
      ]
        .filter(Boolean)
        .join(" · "),
      picture: card.has_front_photo ? <FrontPicture cardId={card.id} serial={card.serial} /> : null,
      matchText: [card.description, card.serial, card.lot, card.player].join(" "),
    }));
}
