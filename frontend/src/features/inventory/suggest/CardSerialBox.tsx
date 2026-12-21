// The box for picking one of our cards by serial. Typing part of the serial, the title or the player drops down the
// cards that fit; picking one fills in its serial and shows the title under the box, to check it is the right card.

import { useState } from "react";
import type { CardStatus } from "../cards/cardsApi";
import { SuggestBox } from "./SuggestBox";
import { suggestCards, type SerialSuggestion } from "./suggestions";

/** The cards that can be sold, traded or sent to a grader (SELLABLE_STATUSES in backend services/cards.py). */
const SELLABLE: CardStatus[] = ["hold", "listed"];

interface CardSerialBoxProps {
  value: string;
  onChange: (serial: string) => void;
  /** Only cards with these statuses are suggested. */
  statuses?: CardStatus[];
  /** Serials already on the form, which can't be added twice. */
  taken?: string[];
  ariaLabel?: string;
  className?: string;
}

export function CardSerialBox(props: CardSerialBoxProps) {
  const { value, onChange, statuses = SELLABLE, taken = [], ariaLabel = "Serial", className } = props;
  const [picked, setPicked] = useState<SerialSuggestion | null>(null);

  return (
    <div className={className}>
      <SuggestBox<SerialSuggestion>
        value={value}
        onType={onChange}
        onPick={(card) => {
          setPicked(card);
          onChange(card.serial);
        }}
        load={async (text) => (await suggestCards(text, statuses)).filter((card) => !taken.includes(card.serial))}
        loadKey={JSON.stringify([statuses, taken])}
        listLabel="Matching cards"
        ariaLabel={ariaLabel}
        placeholder="Serial, player or title"
      />
      {picked && picked.serial === value ? <div className="lbl card-serial-picked">{picked.title}</div> : null}
    </div>
  );
}
