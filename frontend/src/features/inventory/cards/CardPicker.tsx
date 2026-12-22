// Picks one of our cards that can leave (on Hold or Listed) by typing its title, player or serial number. Trade and
// Grading use it.

import { useState } from "react";
import { formatCents } from "../purchase/purchaseLogic";
import { SuggestBox, type Suggestion } from "../suggest/SuggestBox";
import { loadCards, type CardRow } from "./cardsApi";
import { NO_FILTERS } from "./cardTableLogic";

const CARDS_OFFERED = 12;

interface CardSuggestion extends Suggestion {
  card: CardRow;
}

interface CardPickerProps {
  label: string;
  /** Cards already picked: not offered again. */
  picked: number[];
  onPick: (card: CardRow) => void;
}

export function CardPicker({ label, picked, onPick }: CardPickerProps) {
  const [typed, setTyped] = useState("");
  return (
    <SuggestBox<CardSuggestion>
      label={label}
      placeholder="Type a title, player or serial number"
      listLabel="Matching cards"
      value={typed}
      onType={setTyped}
      onPick={({ card }) => {
        setTyped("");
        onPick(card);
      }}
      load={(text) => findCards(text, picked)}
      loadKey={picked.join()}
    />
  );
}

async function findCards(search: string, picked: number[]): Promise<CardSuggestion[]> {
  const { items } = await loadCards({
    statuses: ["hold", "listed"],
    search,
    filters: NO_FILTERS,
    sort: { key: "description", ascending: true },
    limit: CARDS_OFFERED + picked.length,
  });
  return items
    .filter((card) => !picked.includes(card.id))
    .slice(0, CARDS_OFFERED)
    .map((card) => ({
      card,
      title: card.description,
      note: [card.serial, `cost ${formatCents(card.cost_cents)}`].join(" · "),
      matchText: [card.description, card.serial, card.lot, card.player].join(" "),
    }));
}
