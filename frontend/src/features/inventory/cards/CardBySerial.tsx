// The card details window for a card known only by its serial number, opened from a link such as one in History.

import { useEffect } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { CardDetails } from "./CardDetails";
import { loadCardBySerial } from "./cardsApi";

interface Props {
  serial: string;
  onClose: () => void;
  /** Shows a short message: the card may have been deleted since. */
  say: (text: string) => void;
}

export function CardBySerial({ serial, onClose, say }: Props) {
  const card = useLoad(() => loadCardBySerial(serial), serial);

  useEffect(() => {
    if (!card.error) return;
    say(card.error);
    onClose();
    // `say` and `onClose` are rebuilt every render; only a new error matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.error]);

  if (!card.data) return null;
  return <CardDetails cardId={card.data.id} onClose={onClose} onSaved={() => {}} spotOf={() => null} />;
}
